import { caixaDoAnfitriao, mensagemAEnviar, Session, Vault, type CaixaDeSaida, type EntradaDaCaixa } from "@enclave/client-core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type CofreEmMemoria,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The persistent outbox (1.3.42, P-01 and P-05), against a real server.
 *
 * A page killed while a message waits (an iOS kill while suspended, a reload
 * during catch-up, a crash) lost the message: it lived in the interface's
 * memory and, once encrypted, in the session's. Now it is on disk before any
 * encryption, comes back after the reload, and is sent once.
 *
 * "Killed" here is the disk copied as it is (`copia()`) and a new vault and
 * session started on the copy: nothing the old page would have done after that
 * instant reaches the disk the new one reads.
 */

let servidor: ServidorDeTeste
const abertas: { session: Session }[] = []
const OriginalWebSocket = globalThis.WebSocket

/** Every socket the sessions opened: the application sends per channel, and a switch that drops what arrives. */
interface Registo {
  aplicacao: string[]
  surdo: boolean
}
const sockets: Registo[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
  globalThis.WebSocket = class extends OriginalWebSocket {
    readonly registo: Registo = { aplicacao: [], surdo: false }
    constructor(...args: ConstructorParameters<typeof WebSocket>) {
      super(...args)
      sockets.push(this.registo)
    }
    override send(dados: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      if (typeof dados === "string") {
        const trama = JSON.parse(dados) as { kind?: string; channel?: string }
        if (trama.kind === "application" && typeof trama.channel === "string") this.registo.aplicacao.push(trama.channel)
      }
      super.send(dados)
    }
    override addEventListener(tipo: string, ouvinte: EventListenerOrEventListenerObject, opcoes?: boolean | AddEventListenerOptions): void {
      if (tipo !== "message" || typeof ouvinte !== "function") return super.addEventListener(tipo, ouvinte, opcoes)
      // A deaf socket: what the server sends is lost on the way (the echo a killed page never read).
      super.addEventListener(tipo, (evento) => (this.registo.surdo ? undefined : ouvinte.call(this, evento)), opcoes)
    }
  } as typeof WebSocket
}, 30_000)
afterAll(async () => {
  globalThis.WebSocket = OriginalWebSocket
  for (const aberta of abertas.splice(0)) aberta.session.disconnect()
  await servidor?.fechar()
})

const comId = (conta: { vault: Vault }, canal: string, id: string): number =>
  (conta.vault.contents.history[canal] ?? []).filter((m) => m.payload.t === "message" && (m.payload as { id?: unknown }).id === id).length
const corposPorOrdem = (conta: { vault: Vault }, canal: string): string[] =>
  [...(conta.vault.contents.history[canal] ?? [])]
    .filter((m) => m.seq >= 0 && m.payload.t === "message")
    .sort((a, b) => a.seq - b.seq)
    .map((m) => String((m.payload as { body?: unknown }).body ?? ""))

/** The host's send, as the bridges make it. */
function envio(session: Session, canal: string): (entrada: EntradaDaCaixa) => Promise<void> {
  return (entrada) =>
    session.send(canal, mensagemAEnviar(entrada.body, entrada.room, undefined, { id: entrada.id, sentAt: entrada.at }), { daPessoa: true })
}

/** The page dies now: a new vault and session on a copy of the disk, connected, with its outbox. */
async function reabrir(
  conta: ContaDeTeste,
  disco: CofreEmMemoria,
  opcoes: { lerAntes?: boolean } = {},
): Promise<{ session: Session; vault: Vault; caixa: CaixaDeSaida; socket: Registo; pendentes: EntradaDaCaixa[] }> {
  conta.session.disconnect()
  const vault = new Vault(disco)
  await vault.unlock("frase-passe-de-teste")
  const session = new Session(vault, { armazem: conta.armazem })
  abertas.push({ session })
  const caixa = caixaDoAnfitriao(session, vault, disco.caixa)
  session.loadIdentity()
  const pendentes = opcoes.lerAntes ? await caixa.recarregar() : []
  const primeiro = sockets.length
  await session.connect()
  return { session, vault, caixa, socket: sockets[primeiro]!, pendentes }
}

async function par(nomes: [string, string]): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; canal: string; caixa: CaixaDeSaida; socketDaAna: Registo }> {
  const primeiro = sockets.length
  const [ana, bruno] = await contasDeTeste(servidor, nomes, { salaComum: false })
  const socketDaAna = sockets[primeiro]!
  abertas.push(ana!, bruno!)
  const canal = await canalComTodos(servidor, ana!, [bruno!])
  await ana!.session.flush()
  const caixa = caixaDoAnfitriao(ana!.session, ana!.vault, ana!.backend.caixa)
  return { ana: ana!, bruno: bruno!, canal, caixa, socketDaAna }
}

describe("persistent outbox (P-01, P-05)", { timeout: 180_000 }, () => {
  it("a message on disk when the page dies before it leaves comes back after the reload and is sent once", async () => {
    const { ana, bruno, canal, caixa } = await par(["Ana", "Bruno"])
    expect(caixa.duravel()).toBe(true)
    const entrada = caixa.entrada(canal, "antes-de-sair", undefined, undefined)
    // On disk before anything is encrypted; then the page dies.
    expect(await caixa.por(entrada)).toBe(true)
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    const disco = ana.backend.copia()

    const nova = await reabrir(ana, disco)
    const pendentes = await nova.caixa.recarregar()
    expect(pendentes).toEqual([entrada])
    await nova.caixa.enviar(canal, entrada.body, undefined, undefined, entrada.id, envio(nova.session, canal))

    await ate(() => comId(bruno, canal, entrada.id) === 1, "Bruno gets the message")
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes with the echo")
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(comId(bruno, canal, entrada.id)).toBe(1)
    expect(comId(nova, canal, entrada.id)).toBe(1)
    // Its own time travels: the message says when the person sent it.
    const recebida = bruno.vault.contents.history[canal]!.find((m) => (m.payload as { id?: unknown }).id === entrada.id)!
    expect((recebida.payload as { sentAt?: unknown }).sentAt).toBe(entrada.at)
    desligarContas([bruno])
  })

  it("a message that reached the server when the page died is not sent again after the reload", async () => {
    const { ana, bruno, canal, caixa, socketDaAna } = await par(["Carla", "Duarte"])
    // The echo is lost: the page dies before it reads it.
    socketDaAna.surdo = true
    const entrada = caixa.entrada(canal, "chegou-ao-servidor", undefined, undefined)
    await caixa.enviar(canal, entrada.body, undefined, undefined, entrada.id, envio(ana.session, canal))
    await ate(() => comId(bruno, canal, entrada.id) === 1, "Duarte gets the message")
    await ana.session.flush()
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    const disco = ana.backend.copia()

    // The interface reads the outbox before the channel's recovery ran: the entry comes back.
    const nova = await reabrir(ana, disco, { lerAntes: true })
    const [pendente] = nova.pendentes
    expect(pendente?.id).toBe(entrada.id)
    // It sends it again; the session waits for the channel's recovery, which finds it on the server.
    const antes = nova.socket.aplicacao.length
    await nova.caixa.enviar(canal, pendente!.body, undefined, undefined, pendente!.id, envio(nova.session, canal))
    // Nothing of it left: the recovery found it on the server, and the session dropped the send.
    expect(nova.caixa.confirmada(canal, entrada.id)).toBe(true)
    expect(nova.socket.aplicacao.slice(antes).filter((c) => c === canal)).toEqual([])
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes")
    expect(comId(nova, canal, entrada.id)).toBe(1)
    expect(comId(bruno, canal, entrada.id)).toBe(1)
    desligarContas([bruno])
  })

  it("three messages that wait across a reload go out in the order they were typed", async () => {
    const { ana, bruno, canal, caixa } = await par(["Eva", "Filipe"])
    const entradas: EntradaDaCaixa[] = []
    for (const texto of ["um", "dois", "tres"]) {
      const entrada = caixa.entrada(canal, texto, undefined, undefined)
      entradas.push(entrada)
      await caixa.por(entrada)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const disco = ana.backend.copia()
    const nova = await reabrir(ana, disco)
    const pendentes = await nova.caixa.recarregar()
    expect(pendentes.map((p) => p.body)).toEqual(["um", "dois", "tres"])
    // As the interface does: each one at once, without waiting for the one before.
    await Promise.all(pendentes.map((p) => nova.caixa.enviar(canal, p.body, undefined, undefined, p.id, envio(nova.session, canal))))
    await ate(() => corposPorOrdem(bruno, canal).filter((c) => ["um", "dois", "tres"].includes(c)).length === 3, "Filipe gets all three")
    expect(corposPorOrdem(bruno, canal).filter((c) => ["um", "dois", "tres"].includes(c))).toEqual(["um", "dois", "tres"])
    await ate(() => disco.registosDaCaixa.size === 0, "every record goes")
    desligarContas([bruno])
  })

  it("two devices of one account: the reloaded device sends once, and the other device and the member see it once", async () => {
    const { ana, bruno, canal, caixa } = await par(["Gil", "Helena"])
    const telemovel = await emparelharAparelho(ana)
    abertas.push(telemovel)
    await ate(() => telemovel.session.channels.includes(canal), "the phone has the channel", 60_000)
    const entrada = caixa.entrada(canal, "de-um-aparelho", undefined, undefined)
    await caixa.por(entrada)
    const disco = ana.backend.copia()
    const nova = await reabrir(ana, disco)
    const [pendente] = await nova.caixa.recarregar()
    await nova.caixa.enviar(canal, pendente!.body, undefined, undefined, pendente!.id, envio(nova.session, canal))
    await ate(() => comId(bruno, canal, entrada.id) === 1 && comId(telemovel, canal, entrada.id) === 1, "Helena and the phone get it", 30_000)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(comId(bruno, canal, entrada.id)).toBe(1)
    expect(comId(telemovel, canal, entrada.id)).toBe(1)
    // The outbox is this device's: the phone has none of it.
    expect(telemovel.backend.registosDaCaixa.size).toBe(0)
    await ate(() => disco.registosDaCaixa.size === 0, "the record goes")
    desligarContas([bruno, telemovel])
  })

  it("a message the person discards does not come back after a reload", async () => {
    const { ana, bruno, canal, caixa } = await par(["Ines", "Joao"])
    const entrada = caixa.entrada(canal, "descartada", undefined, undefined)
    await caixa.por(entrada)
    await caixa.apagar(entrada.id)
    const nova = await reabrir(ana, ana.backend.copia())
    expect(await nova.caixa.recarregar()).toEqual([])
    desligarContas([bruno])
  })
})
