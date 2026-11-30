import type { Payload } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  type ContaDeTeste,
  levantarServidor,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A move sent while the moved person's device catches up (A-014).
 *
 * At connect every channel is marked for catch-up, so live frames wait at the
 * gate. The recovery pages read up to the server head and fetch the move
 * themselves, with `aoVivo` false. Voice signaling only works live, so the
 * move was dropped, and the held live copy was then skipped because the anchor
 * had already passed it. The mover saw "You moved X to Y", and X stayed.
 *
 * A move that is seconds old is still an order for now. An old one is not.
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

const texto = (body: string): Payload =>
  ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], mentions: [], links: [] }) as Payload

async function carlaAtrasada(
  antes?: (ana: ContaDeTeste, carla: ContaDeTeste, canal: string) => Promise<void>,
): Promise<{ ana: ContaDeTeste; carla: ContaDeTeste; canal: string }> {
  const contas = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
  abertas.push(...contas)
  const [ana, bruno, carla] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  const canal = await canalComTodos(servidor, ana, [bruno, carla])
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  // Carla goes away and Bruno writes 600 lines.
  carla.session.disconnect()
  await antes?.(ana, carla, canal)
  for (let lote = 0; lote < 24; lote++) {
    await bruno.session.sendBatch(canal, Array.from({ length: 25 }, (_, i) => texto(`away ${lote * 25 + i + 1}`)))
  }
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  return { ana, carla, canal }
}

describe("a voice move during the target's catch-up", () => {
  it("a move sent while Carla catches up reaches her session once", async () => {
    const { ana, carla, canal } = await carlaAtrasada()
    const movidas: Array<{ room: string }> = []
    carla.session.on("voice", (v) => {
      if (v.channel === canal && v.payload.t === "voice.move") movidas.push({ room: v.payload.room })
    })
    let enviada: Promise<void> | undefined
    let durante = false
    carla.session.on("message", (m) => {
      if (m.channel !== canal || enviada !== undefined) return
      // The first line of the backlog: Carla is in catch-up now.
      durante = carla.session.aRecuperar(canal)
      enviada = ana.session.moveVoice(canal, carla.session.identity.address, "balcao", "estudio")
    })
    void carla.session.connect()
    await ate(() => enviada !== undefined, "Ana moves Carla during the catch-up", 60_000)
    await enviada
    expect(durante).toBe(true)
    await ate(() => !carla.session.aRecuperar(canal), "Carla ends the catch-up", 60_000)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(movidas).toEqual([{ room: "balcao" }])
  }, 180_000)

  it("a move older than 30 s read in the catch-up is still dropped", async () => {
    // Ana's old move goes in while Carla is away, before Bruno's 600 lines.
    const { carla, canal } = await carlaAtrasada((ana, carla, canal) =>
      ana.session.send(canal, {
        t: "voice.move",
        subject: carla.session.identity.address,
        room: "balcao",
        de: "estudio",
        at: Date.now() - 31_000,
      } as Payload),
    )
    const movidas: string[] = []
    carla.session.on("voice", (v) => {
      if (v.channel === canal && v.payload.t === "voice.move") movidas.push(v.payload.room)
    })
    let viu = 0
    carla.session.on("message", (m) => {
      if (m.channel === canal) viu++
    })
    void carla.session.connect()
    await ate(() => viu >= 600 && !carla.session.aRecuperar(canal), "Carla ends the catch-up", 60_000)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(movidas).toEqual([])
  }, 180_000)
})
