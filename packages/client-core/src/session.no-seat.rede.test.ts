import { SeatLost } from "./sessao/seatLost.js"
import { DatabaseSync } from "node:sqlite"
import type { Payload } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/** Error 350 with a real server (1.4.20, A-6). The causes one by one: `sessao/seatLost.test.ts`. */

let server: ServidorDeTeste
const open: ContaDeTeste[] = []
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterAll(async () => {
  await server?.fechar()
})
afterEach(() => desligarContas(open.splice(0)))

const text = (body: string): Payload => ({ t: "message", id: crypto.randomUUID(), body, sentAt: 1, mentions: [], attachments: [] })

/** What a server that forgot this account's place looks like. */
function forgetSeat(channel: string, address: string): void {
  const db = new DatabaseSync(server.baseDeDados)
  db.prepare("DELETE FROM subscriptions WHERE channel = ? AND address = ?").run(channel, address)
  db.prepare("DELETE FROM events WHERE channel = ? AND recipient = ?").run(channel, address)
  db.close()
}

describe("a send the server refuses for lack of a seat", () => {
  it("the seat is really gone: the app asks for it first, and says 350 once when the server stays silent", async () => {
    const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(ana, bruno)
    const channel = await canalComTodos(server, ana, [bruno])
    bruno.session.disconnect()
    forgetSeat(channel, bruno.address)
    // Only the two steps of a lost seat: under load the old Welcome can come again here, and its log line is another matter.
    const codes: string[] = []
    bruno.session.on("status", (s) => {
      if (s.channel === channel && (s.code === "channel-no-seat" || s.code === "channel-orphaned")) codes.push(s.code)
    })
    await bruno.session.connect()
    await bruno.session.send(channel, text("está aí alguém?")).catch(() => {})
    await ate(() => codes.includes("channel-orphaned"), "the person is told", SeatLost.RECEIPT_MS + 10_000)
    expect(codes[0]).toBe("channel-no-seat")
    await bruno.session.send(channel, text("e agora?")).catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(codes.filter((c) => c === "channel-orphaned")).toHaveLength(1)
  }, 90_000)
})
