import { CAPACIDADE_HISTORICO_RECUSADO, generateIdentity, moradaDeSala, toBase64 } from "@enclave/protocol"
import { afterEach, describe, expect, it } from "vitest"
import { COMMIT_DEPOIS_DO_ECO, Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { Gateway } from "./gateway.js"

/**
 * A-037: a slow phone in catch-up was killed at 64 MiB queued, again and again.
 *
 * The client asks for history pages with a 10 s wait and four channels in
 * flight. On a slow link every page came late, the client asked for the next
 * ones anyway, and the server wrote every page into a queue that only grew,
 * until `FILA_MAXIMA_BYTES` and `terminate()`. Nothing showed it: the count had
 * no reader and no log line.
 *
 * Now a history page is not written into a full queue: the server answers
 * "retry later" (`retryAfterMs`) instead. A connection dropped at the cap
 * writes a log line, and the drops are in `GET /_interno/canais`.
 */

let servidor: ServidorDeTeste | undefined
const clientes: Cliente[] = []
const filaDoHistorico = Gateway.FILA_DO_HISTORICO_BYTES
const filaMaxima = Gateway.FILA_MAXIMA_BYTES
const registar = Gateway.registar

afterEach(async () => {
  Gateway.FILA_DO_HISTORICO_BYTES = filaDoHistorico
  Gateway.FILA_MAXIMA_BYTES = filaMaxima
  Gateway.registar = registar
  for (const c of clientes.splice(0)) c.fechar()
  await servidor?.fechar()
  servidor = undefined
})

async function ligar(s: ServidorDeTeste, identidade = generateIdentity(s.casa)): Promise<Cliente> {
  const cliente = await Cliente.ligar(s.url, identidade, { capacidades: [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_HISTORICO_RECUSADO] })
  clientes.push(cliente)
  return cliente
}

/** A channel of `dono` with `n` events of `bytes` each, and `leitor` subscribed to it. */
async function canalCheio(dono: Cliente, leitor: Cliente, n: number, bytes: number): Promise<string> {
  const canal = moradaDeSala((servidor as ServidorDeTeste).casa)
  dono.enviar({ t: "channel.subscribe", channels: [canal] })
  await dono.ateAoPong()
  for (let i = 0; i < n; i++) {
    dono.enviar({ t: "channel.send", channel: canal, kind: "application", ciphertext: toBase64(new Uint8Array(bytes).fill(i)), ref: `r${i}` })
    await dono.proximoDe("channel.event")
  }
  leitor.enviar({ t: "channel.subscribe", channels: [canal] })
  await leitor.ateAoPong()
  return canal
}

/** The next `channel.backfill.page`, past whatever the queue held before it. */
async function paginaSeguinte(cliente: Cliente) {
  for (let i = 0; i < 200; i++) {
    const frame = await cliente.proximo()
    if (frame.t === "channel.backfill.page") return frame
    if (frame.t === "error" && frame.code === "timeout") break
  }
  throw new Error("no channel.backfill.page")
}

describe("A-037: history pages and a full socket queue", () => {
  it("a slow socket gets a retry-later page, not a page into its full queue, and is not terminated", async () => {
    servidor = await levantarServidor()
    // Two connections of one account: the owner's, so both are seated in the channel.
    const conta = generateIdentity(servidor.casa)
    const dono = await ligar(servidor, conta)
    const lento = await ligar(servidor, conta)
    const canal = await canalCheio(dono, lento, 4, 64 * 1024)
    // Small numbers, so loopback's kernel buffers fill and the queue shows in `bufferedAmount`.
    Gateway.FILA_DO_HISTORICO_BYTES = 256 * 1024

    lento.pausarLeitura()
    // The channel goes on talking while the phone does not read: its queue grows.
    for (let i = 0; i < 24; i++) {
      dono.enviar({ t: "channel.send", channel: canal, kind: "application", ciphertext: toBase64(new Uint8Array(768 * 1024).fill(i)), ref: `g${i}` })
      await dono.proximoDe("channel.event")
    }
    // The phone asks for history with its queue full.
    lento.enviar({ t: "channel.backfill", channel: canal, afterSeq: -1, limit: 200, ref: "p1" })
    await dono.ateAoPong()
    lento.retomarLeitura()

    const pagina = await paginaSeguinte(lento)
    expect(pagina.ref).toBe("p1")
    expect(pagina.events).toEqual([])
    expect(pagina.more).toBe(true)
    expect(pagina.retryAfterMs).toBeGreaterThan(0)

    // Still connected: a later page, with the queue drained, carries events.
    lento.enviar({ t: "channel.backfill", channel: canal, afterSeq: -1, limit: 2, ref: "p2" })
    const depois = await paginaSeguinte(lento)
    expect(depois.ref).toBe("p2")
    expect(depois.events.length).toBeGreaterThan(0)
  }, 60_000)

  it("a connection dropped at the queue cap writes a log line and shows in /_interno/canais", async () => {
    const linhas: string[] = []
    Gateway.registar = (linha) => void linhas.push(linha)
    servidor = await levantarServidor()
    // Two connections of one account: the owner's, so both are seated in the channel.
    const conta = generateIdentity(servidor.casa)
    const dono = await ligar(servidor, conta)
    const lento = await ligar(servidor, conta)
    const canal = await canalCheio(dono, lento, 1, 16)
    Gateway.FILA_MAXIMA_BYTES = 2 * 1024 * 1024

    const fechou = lento.fechado()
    lento.pausarLeitura()
    for (let i = 0; i < 24; i++) {
      dono.enviar({ t: "channel.send", channel: canal, kind: "application", ciphertext: toBase64(new Uint8Array(768 * 1024).fill(i)), ref: `g${i}` })
      await dono.proximoDe("channel.event")
    }
    lento.retomarLeitura()
    await fechou

    expect(linhas.some((linha) => /^enclave: slow-connection: dropped account \S+ with \d+ bytes queued$/.test(linha))).toBe(true)
    const resposta = await servidor.enclave.app.inject({ method: "GET", url: "/_interno/canais", remoteAddress: "127.0.0.1" })
    expect(resposta.json().contagens.slowDropped.ultimaHora).toBeGreaterThanOrEqual(1)
  }, 60_000)
})
