import { DatabaseSync } from "node:sqlite"
import type { Payload } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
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
 * The voice presence beat by the ephemeral signal (catch-up chatter, 25/11/2026).
 *
 * In the busiest channel on 24/11, the steady floor of 588-byte events was the
 * `voice.join` beat of whoever sat in a call: 72 an hour per person, stored 30
 * days, decrypted again by every device that comes back. The beat in between
 * the stored ones now goes by `channel.sinal`, keyed from the MLS exporter and
 * signed by the device, as typing does since 12/11.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeEach(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

function eventosGuardados(canal: string): number {
  const db = new DatabaseSync(servidor.baseDeDados, { readOnly: true })
  try {
    return (db.prepare("SELECT count(*) AS n FROM events WHERE channel = ?").get(canal) as { n: number }).n
  } finally {
    db.close()
  }
}

describe("o batimento de voz, pelo sinal efémero", () => {
  it("o Bruno ouve o `voice.join` da Ana, e o servidor não guarda nada", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    const ouvidos: { from: string; payload: Payload }[] = []
    bruno!.session.on("voice", (evento) => {
      if (evento.channel === canal) ouvidos.push(evento)
    })
    const antes = eventosGuardados(canal)
    const batida = { t: "voice.join", room: "tasca", at: Date.now(), video: false, sframe: true, alone: false, joinId: "j1" } as Payload
    expect(await ana!.session.sinalizarVoz(canal, batida)).toBe(true)
    await ate(() => ouvidos.length > 0, "o Bruno ouve a Ana na sala de voz", 10_000)
    expect(ouvidos[0]).toMatchObject({ from: ana!.address, payload: { t: "voice.join", room: "tasca", joinId: "j1" } })
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(eventosGuardados(canal)).toBe(antes)
  }, 90_000)

  it("só o `voice.join` vai por aqui: o resto da sinalização diz `false` e fica para o caminho guardado", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    expect(await ana!.session.sinalizarVoz(canal, { t: "voice.leave", at: Date.now() } as Payload)).toBe(false)
    expect(await ana!.session.sinalizarVoz(canal, { t: "voice.move", subject: bruno!.address, room: "x", at: Date.now() } as Payload)).toBe(false)
  }, 90_000)
})
