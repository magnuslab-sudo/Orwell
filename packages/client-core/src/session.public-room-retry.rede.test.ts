import { afterEach, describe, expect, it, vi } from "vitest"
import type { ServerFrame } from "@enclave/protocol"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
// The sessions of the test server come from the built core: patch that one.
import { SalaPublica } from "@enclave/client-core"

/**
 * A public-room send whose answer is lost, sent again (1.4.7, D9 and P-01),
 * with real sessions against a real server at production limits.
 *
 * The server stores the message and answers; the answer does not reach Ana,
 * so her send times out. Her outbox sends the same message again (same id).
 * Before, the retry signed a second event with the same message id and a new
 * seq, and every member saw the message twice. Now there is one message for
 * everybody, on screen (the `message` events) and in the vault.
 */

vi.setConfig({ testTimeout: 120_000 })

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []
const aoFrame = SalaPublica.prototype.aoFrame
const prazo = SalaPublica.PRAZO_MS
const enviarNoSocket = WebSocket.prototype.send

afterEach(async () => {
  SalaPublica.prototype.aoFrame = aoFrame
  WebSocket.prototype.send = enviarNoSocket
  SalaPublica.PRAZO_MS = prazo
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

async function conta(s: ServidorDeTeste, nome: string): Promise<ContaDeTeste> {
  const [nova] = await contasDeTeste(s, [nome.toLowerCase()])
  const c = nova as ContaDeTeste
  contas.push(c)
  return c
}

/** The `message` events a session emitted for this message id. */
function vistas(c: ContaDeTeste, id: string): number[] {
  const seqs: number[] = []
  c.session.on("message", (evento) => {
    const p = evento.payload as { t: string; id?: unknown }
    if (p.t === "message" && p.id === id) seqs.push(evento.seq)
  })
  return seqs
}

const naHistoria = (c: ContaDeTeste, sala: string, id: string): number =>
  c.session.history(sala).filter((m) => m.payload.t === "message" && (m.payload as { id?: unknown }).id === id).length

describe("public room: a timed-out send sent again is one message (1.4.7, D9, P-01)", () => {
  it("the answer to the first pub.send is lost; the retry with the same id gives one message to every member", async () => {
    servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } })
    const s = servidor
    const ana = await conta(s, "AnaRetry")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined", 30_000)
    const bruno = await conta(s, "BrunoRetry")
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined", 30_000)

    const id = `retry-${Date.now()}`
    const mensagem = { t: "message" as const, id, sentAt: Date.now(), body: "only once", attachments: [], links: [], mentions: [] }
    const deBruno = vistas(bruno, id)
    const deAna = vistas(ana, id)

    // The server's answer to the first pub.send that carries this message is lost on the way.
    let refAPerder: string | null = null
    let perdida = false
    WebSocket.prototype.send = function (this: WebSocket, dados: Parameters<WebSocket["send"]>[0]): void {
      if (refAPerder === null && typeof dados === "string" && dados.includes('"t":"pub.send"') && dados.includes(id)) {
        refAPerder = (JSON.parse(dados) as { ref: string }).ref
      }
      enviarNoSocket.call(this, dados)
    }
    SalaPublica.PRAZO_MS = 1_500
    SalaPublica.prototype.aoFrame = function (this: SalaPublica, frame: ServerFrame): boolean {
      if (!perdida && frame.t === "pub.sent" && refAPerder !== null && frame.ref === refAPerder) {
        perdida = true
        return true
      }
      return aoFrame.call(this, frame)
    }
    await expect(ana.session.send(s.sala, mensagem, { daPessoa: true })).rejects.toThrow(/did not answer in time/)
    expect(perdida).toBe(true)
    SalaPublica.PRAZO_MS = prazo
    await ate(() => deBruno.length === 1, "Bruno got the message", 30_000)

    // The outbox sends it again, with the same id.
    await ana.session.send(s.sala, mensagem, { daPessoa: true })
    // And once more after it is seen (a reconnect resend): nothing goes out.
    await ana.session.send(s.sala, mensagem, { daPessoa: true })
    await new Promise((resolve) => setTimeout(resolve, 2_000))

    // A device that was not there reads the log.
    const carla = await conta(s, "CarlaRetry")
    await ate(() => carla.session.salaPublica.juntos, "Carla joined", 30_000)
    await ate(() => naHistoria(carla, s.sala, id) > 0, "Carla read the message", 30_000)
    await new Promise((resolve) => setTimeout(resolve, 1_000))

    expect({
      bruno: deBruno.length,
      brunoHistory: naHistoria(bruno, s.sala, id),
      ana: new Set(deAna).size,
      anaHistory: naHistoria(ana, s.sala, id),
      carlaHistory: naHistoria(carla, s.sala, id),
    }).toEqual({ bruno: 1, brunoHistory: 1, ana: 1, anaHistory: 1, carlaHistory: 1 })
    expect(new Set([...deAna, ...deBruno]).size).toBe(1)
  })
})
