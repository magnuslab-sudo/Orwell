import { PausaDaLigacao, Session } from "@enclave/client-core"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The paused connection (A-046), against a real server.
 *
 * iOS fires `pagehide` with `persisted` on every screen lock and app switch. The
 * web host closed the socket there and ran the whole connection again on return
 * (`welcome.resync`, catch-up of every channel, history restarts), even for a
 * 2 s lock. Now the host pauses the session: the socket stays open, frames are
 * held without being applied, nothing is sent, and the return applies them and
 * only checks the connection.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const OriginalWebSocket = globalThis.WebSocket
const limiteAntes = PausaDaLigacao.BYTES_MAXIMOS
/** Every socket a session opened, and the frames it sent, in order. */
const sockets: { tramas: string[] }[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
  globalThis.WebSocket = class extends OriginalWebSocket {
    readonly registo = { tramas: [] as string[] }
    constructor(...args: ConstructorParameters<typeof WebSocket>) {
      super(...args)
      sockets.push(this.registo)
    }
    override send(dados: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      if (typeof dados === "string") this.registo.tramas.push((JSON.parse(dados) as { t: string }).t)
      super.send(dados)
    }
  } as typeof WebSocket
}, 30_000)
afterEach(() => {
  PausaDaLigacao.BYTES_MAXIMOS = limiteAntes
})
afterAll(async () => {
  globalThis.WebSocket = OriginalWebSocket
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

const corpos = (conta: ContaDeTeste, canal: string): string[] =>
  (conta.vault.contents.history[canal] ?? []).map((m) => String((m.payload as { body?: unknown }).body ?? ""))

/** Waits until no vault write happened for `quietoMs`. */
async function assentar(conta: ContaDeTeste, quietoMs = 1_000): Promise<void> {
  let ultima = conta.backend.escritas
  let paradoDesde = Date.now()
  await ate(() => {
    if (conta.backend.escritas !== ultima) {
      ultima = conta.backend.escritas
      paradoDesde = Date.now()
    }
    return Date.now() - paradoDesde >= quietoMs
  }, "the vault settles", 30_000)
}
const mensagem = (texto: string) => ({ t: "message" as const, id: `m-${texto}`, sentAt: Date.now(), body: texto, attachments: [], mentions: [], links: [] })

async function par(nomes: [string, string]): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; canal: string; socketDaAna: { tramas: string[] } }> {
  const primeiro = sockets.length
  const [ana, bruno] = await contasDeTeste(servidor, nomes, { salaComum: false })
  const socketDaAna = sockets[primeiro]!
  abertas.push(ana!, bruno!)
  const canal = await canalComTodos(servidor, ana!, [bruno!])
  await ana!.session.flush()
  return { ana: ana!, bruno: bruno!, canal, socketDaAna }
}

describe("paused connection (A-046)", { timeout: 120_000 }, () => {
  it("a short pause keeps the socket: frames wait, nothing is sent or written, and the return applies them with no new connection", async () => {
    const { ana, bruno, canal, socketDaAna } = await par(["Ana", "Bruno"])
    const socketsAntes = sockets.length
    const tramasAntes = socketDaAna.tramas.length

    expect(ana.session.pausar()).toBe(true)
    expect(ana.session.emPausa()).toBe(true)
    // The pause saves what waited for the batch timer; then nothing more.
    await assentar(ana)
    const escritasAntes = ana.backend.escritas

    await bruno.session.send(canal, mensagem("durante-a-pausa"))
    // The frame reaches Ana's socket, and is held there, not applied.
    await ate(() => ana.session.tramasRetidas() > 0, "the frame reaches the paused socket")
    expect(corpos(ana, canal)).not.toContain("durante-a-pausa")
    // Nothing goes out while paused.
    await expect(ana.session.send(canal, mensagem("de-ana-na-pausa"))).rejects.toThrow()
    // The UI's own return check does nothing while paused: the host resumes.
    expect(ana.session.retomar({ escondidaMs: 2_000, suspende: true })).toBe("nada")
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(ana.backend.escritas).toBe(escritasAntes)

    const volta = ana.session.sairDaPausa()
    expect(volta).not.toBe("religar")
    expect(ana.session.emPausa()).toBe(false)
    await ate(() => corpos(ana, canal).includes("durante-a-pausa"), "Ana applies the held message")
    // No new socket, no second login, no Welcome resync.
    expect(sockets.length).toBe(socketsAntes)
    const enviadasDepois = socketDaAna.tramas.slice(tramasAntes)
    for (const t of ["hello", "auth.begin", "welcome.resync", "channel.subscribe"]) expect(enviadasDepois).not.toContain(t)
    // And Ana writes again on the same socket.
    await ana.session.send(canal, mensagem("depois-da-pausa"))
    await ate(() => corpos(bruno, canal).includes("depois-da-pausa"), "Bruno gets Ana's message after the pause")
  })

  it("a pause past the frame limit gives the frames up, and the return connects again and recovers them", async () => {
    const { ana, bruno, canal } = await par(["Carla", "Duarte"])
    PausaDaLigacao.BYTES_MAXIMOS = 10
    const socketsAntes = sockets.length
    expect(ana.session.pausar()).toBe(true)
    await bruno.session.send(canal, mensagem("alem-do-limite"))
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(ana.session.tramasRetidas()).toBe(0)
    expect(ana.session.sairDaPausa()).toBe("religar")
    await ate(() => corpos(ana, canal).includes("alem-do-limite"), "Carla recovers the message on the new connection")
    expect(sockets.length).toBe(socketsAntes + 1)
  })

  it("a stop for good during a pause closes the socket and ends the pause", async () => {
    const { ana } = await par(["Eva", "Filipe"])
    expect(ana.session.pausar()).toBe(true)
    ana.session.disconnect()
    expect(ana.session.emPausa()).toBe(false)
    expect(ana.session.connection).toBe("offline")
    expect(ana.session.sairDaPausa()).toBe("nada")
  })

  it("the host's stop during a pause keeps the socket, and the resume of writing comes back to it", async () => {
    const { ana, bruno, canal } = await par(["Gil", "Helena"])
    const socketsAntes = sockets.length
    expect(ana.session.pausar()).toBe(true)
    // What the web host does on a suspend after the pause: the session stops writing, the socket stays.
    ana.session.pararDeEscrever()
    expect(ana.session.escreve()).toBe(false)
    expect(ana.session.emPausa()).toBe(true)
    await bruno.session.send(canal, mensagem("na-pausa-selada"))
    await ate(() => ana.session.tramasRetidas() > 0, "the frame reaches the paused socket")
    expect(ana.session.retomarEscrita()).toBe(true)
    ana.session.sairDaPausa()
    await ate(() => corpos(ana, canal).includes("na-pausa-selada"), "Gil applies the held message")
    expect(sockets.length).toBe(socketsAntes)
  })

  it("no pause without a live connection", async () => {
    const { ana } = await par(["Ines", "Joao"])
    ana.session.disconnect()
    expect(ana.session.pausar()).toBe(false)
    expect(ana.session.emPausa()).toBe(false)
  })

  it("a long silent pause makes the return connect again (the 30 s rule)", async () => {
    const { ana } = await par(["Luis", "Marta"])
    const socketsAntes = sockets.length
    const ausenciaAntes = Session.AUSENCIA_QUE_RELIGA_MS
    Session.AUSENCIA_QUE_RELIGA_MS = 200
    try {
      /*
        The rule has two halves, and the server decides which one a pause meets:
        a frame during the pause means the socket delivered (nothing to do); a
        pause with no frame at all, past the absence, connects again. Right after
        login the server may still push a frame or two, so this asks until one
        pause is silent, and checks the first half on the way.
      */
      let feito = "nada"
      for (let tentativa = 0; tentativa < 10 && feito !== "religar"; tentativa++) {
        expect(ana.session.pausar()).toBe(true)
        await new Promise((resolve) => setTimeout(resolve, 300))
        const comTramas = ana.session.tramasRetidas() > 0
        feito = ana.session.sairDaPausa()
        if (comTramas) expect(feito).not.toBe("religar")
      }
      expect(feito).toBe("religar")
    } finally {
      Session.AUSENCIA_QUE_RELIGA_MS = ausenciaAntes
    }
    await ate(() => ana.session.connection === "online" && sockets.length === socketsAntes + 1, "a new connection")
  })
})
