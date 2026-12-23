import { caixaDoAnfitriao, Session, Vault, type CaixaDeSaida } from "@enclave/client-core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type CofreEmMemoria,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Deleting, editing and reacting through the outbox (1.4.17), against a real
 * server.
 *
 * Before, only a message went through the outbox. A delete, an edit or a
 * reaction was applied on this device and then sent straight by the session.
 * With a dead connection and a reload, the act never reached anyone, and this
 * device showed it as done for ever.
 *
 * "Dead connection" here is a socket that takes the frame and drops it (a
 * half-open link). "Reload" is the disk copied as it is and a new vault and
 * session started on the copy, as in `session.caixa.rede.test.ts`.
 */

let servidor: ServidorDeTeste
const abertas: { session: Session }[] = []
const OriginalWebSocket = globalThis.WebSocket

interface Registo {
  /** Application frames this socket put on the wire, by channel. */
  aplicacao: string[]
  /** What the server sends is lost on the way. */
  surdo: boolean
  /** What this side sends is lost on the way. */
  mudo: boolean
}
const sockets: Registo[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
  globalThis.WebSocket = class extends OriginalWebSocket {
    readonly registo: Registo = { aplicacao: [], surdo: false, mudo: false }
    constructor(...args: ConstructorParameters<typeof WebSocket>) {
      super(...args)
      sockets.push(this.registo)
    }
    override send(dados: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      if (typeof dados === "string") {
        const trama = JSON.parse(dados) as { kind?: string; channel?: string }
        if (trama.kind === "application" && typeof trama.channel === "string") {
          if (this.registo.mudo) return
          this.registo.aplicacao.push(trama.channel)
        }
      }
      super.send(dados)
    }
    override addEventListener(tipo: string, ouvinte: EventListenerOrEventListenerObject, opcoes?: boolean | AddEventListenerOptions): void {
      if (tipo !== "message" || typeof ouvinte !== "function") return super.addEventListener(tipo, ouvinte, opcoes)
      super.addEventListener(tipo, (evento) => (this.registo.surdo ? undefined : ouvinte.call(this, evento)), opcoes)
    }
  } as typeof WebSocket
}, 30_000)
afterAll(async () => {
  globalThis.WebSocket = OriginalWebSocket
  for (const aberta of abertas.splice(0)) aberta.session.disconnect()
  await servidor?.fechar()
})

type Guardada = { seq: number; sender: string; payload: Record<string, unknown> & { t: string } }
/** The conversation and the channel's kept state: an edit and a delete live in the second. */
const historia = (conta: { vault: Vault }, canal: string): Guardada[] =>
  [...(conta.vault.contents.history[canal] ?? []), ...(conta.vault.contents.estadoDoCanal?.[canal] ?? [])] as unknown as Guardada[]
const doTipo = (conta: { vault: Vault }, canal: string, t: string, alvo: string): Guardada[] =>
  historia(conta, canal).filter((m) => m.payload.t === t && m.payload["target"] === alvo)

/** The page dies now: a new vault and session on a copy of the disk, connected, with its outbox. */
async function reabrir(conta: ContaDeTeste, disco: CofreEmMemoria): Promise<{ session: Session; vault: Vault; caixa: CaixaDeSaida; socket: Registo }> {
  conta.session.disconnect()
  const vault = new Vault(disco)
  await vault.unlock("frase-passe-de-teste")
  const session = new Session(vault, { armazem: conta.armazem })
  abertas.push({ session })
  const caixa = caixaDoAnfitriao(session, vault, disco.caixa)
  session.loadIdentity()
  const primeiro = sockets.length
  await session.connect()
  return { session, vault, caixa, socket: sockets[primeiro]! }
}

async function par(nomes: [string, string]): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; canal: string; caixa: CaixaDeSaida; socketDaAna: Registo; alvo: string }> {
  const primeiro = sockets.length
  const [ana, bruno] = await contasDeTeste(servidor, nomes, { salaComum: false })
  const socketDaAna = sockets[primeiro]!
  abertas.push(ana!, bruno!)
  const canal = await canalComTodos(servidor, ana!, [bruno!])
  const caixa = caixaDoAnfitriao(ana!.session, ana!.vault, ana!.backend.caixa)
  const alvo = crypto.randomUUID()
  await ana!.session.send(canal, { t: "message", id: alvo, body: "o que foi dito", attachments: [], sentAt: Date.now() }, { daPessoa: true })
  await ate(() => historia(bruno!, canal).some((m) => m.payload.t === "message" && m.payload["id"] === alvo), "the other member has the message")
  await ana!.session.flush()
  return { ana: ana!, bruno: bruno!, canal, caixa, socketDaAna, alvo }
}

describe("delete, edit and react through the outbox (R1-02)", { timeout: 180_000 }, () => {
  it("a delete made on a dead connection reaches the other member after a reload, once", async () => {
    const { ana, bruno, canal, caixa, socketDaAna, alvo } = await par(["Ana", "Bruno"])
    socketDaAna.mudo = true
    await caixa.agir(canal, { t: "redact", target: alvo })
    // Applied on this device, on disk in the outbox, and never on the wire.
    expect(doTipo(ana, canal, "redact", alvo)).toHaveLength(1)
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(doTipo(bruno, canal, "redact", alvo)).toHaveLength(0)
    await ana.session.flush()
    const disco = ana.backend.copia()

    // The reload: the new session sends what waits by itself when it is online.
    const nova = await reabrir(ana, disco)
    await ate(() => doTipo(bruno, canal, "redact", alvo).length === 1, "the other member gets the delete")
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes with the echo")
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(doTipo(bruno, canal, "redact", alvo)).toHaveLength(1)
    // Two frames in the channel after the reload: the delete, and this account's profile.
    expect(nova.socket.aplicacao.filter((c) => c === canal)).toHaveLength(2)
    // This device keeps one delete, now with the server's number.
    expect(doTipo(nova, canal, "redact", alvo)).toHaveLength(1)
    expect(doTipo(nova, canal, "redact", alvo)[0]!.seq).toBeGreaterThanOrEqual(0)
    desligarContas([bruno])
  })

  it("an edit made on a dead connection reaches the other member after a reload, with the time the person made it", async () => {
    const { ana, bruno, canal, caixa, socketDaAna, alvo } = await par(["Carla", "Duarte"])
    socketDaAna.mudo = true
    await caixa.agir(canal, { t: "edit", target: alvo, body: "o que devia ter sido dito" })
    const feita = doTipo(ana, canal, "edit", alvo)[0]!
    await ana.session.flush()
    const disco = ana.backend.copia()

    await reabrir(ana, disco)
    await ate(() => doTipo(bruno, canal, "edit", alvo).length === 1, "the other member gets the edit")
    const recebida = doTipo(bruno, canal, "edit", alvo)[0]!
    expect(recebida.payload["body"]).toBe("o que devia ter sido dito")
    expect(recebida.payload["id"]).toBe(feita.payload["id"])
    expect(recebida.payload["editedAt"]).toBe(feita.payload["editedAt"])
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes with the echo")
    desligarContas([bruno])
  })

  it("a reaction made on a dead connection reaches the other member after a reload", async () => {
    const { ana, bruno, canal, caixa, socketDaAna, alvo } = await par(["Eva", "Filipe"])
    socketDaAna.mudo = true
    await caixa.agir(canal, { t: "reaction", target: alvo, emoji: "👍", remove: false })
    await ana.session.flush()
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    const disco = ana.backend.copia()

    await reabrir(ana, disco)
    await ate(() => doTipo(bruno, canal, "reaction", alvo).length >= 1, "the other member gets the reaction")
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes with the echo")
    desligarContas([bruno])
  })

  it("a delete that reached the server before the page died is not sent again", async () => {
    const { ana, bruno, canal, caixa, socketDaAna, alvo } = await par(["Gil", "Helena"])
    // The echo is lost: the page dies before it reads it.
    socketDaAna.surdo = true
    await caixa.agir(canal, { t: "redact", target: alvo })
    await ate(() => doTipo(bruno, canal, "redact", alvo).length === 1, "the other member gets the delete")
    await ana.session.flush()
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    const disco = ana.backend.copia()

    const nova = await reabrir(ana, disco)
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes")
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    // One frame in the channel after the reload: this account's profile, as on every connection. No delete.
    expect(nova.socket.aplicacao.filter((c) => c === canal)).toHaveLength(1)
    expect(doTipo(bruno, canal, "redact", alvo)).toHaveLength(1)
    desligarContas([bruno])
  })

  it("with no connection the act waits, and goes out when the same session is online again", async () => {
    const { ana, bruno, canal, caixa, alvo } = await par(["Ines", "Joao"])
    ana.session.disconnect()
    // No error to the person: the act is on disk and goes out later.
    await expect(caixa.agir(canal, { t: "redact", target: alvo })).resolves.toBe("espera")
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    await ana.session.connect()
    await ate(() => doTipo(bruno, canal, "redact", alvo).length === 1, "the other member gets the delete")
    await ate(() => ana.backend.registosDaCaixa.size === 0, "the record goes with the echo")
    desligarContas([bruno])
  })

  it("an act the session refuses for good is an error, and leaves no record", async () => {
    const { ana, bruno, canal, alvo } = await par(["Kika", "Luis"])
    // Bruno does not moderate: Ana's message is not his to delete.
    const caixaDoBruno = caixaDoAnfitriao(bruno.session, bruno.vault, bruno.backend.caixa)
    await expect(caixaDoBruno.agir(canal, { t: "redact", target: alvo })).rejects.toThrow("only the author or a moderator")
    expect(bruno.backend.registosDaCaixa.size).toBe(0)
    desligarContas([ana, bruno])
  })
})
