import { Session } from "@enclave/client-core"
import type { Payload } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/** What happens when something stops half way (1.4.20: H-5, H-6, H-7). */

let server: ServidorDeTeste
const open: ContaDeTeste[] = []
const send = WebSocket.prototype.send
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterAll(async () => {
  await server?.fechar()
})
afterEach(() => {
  WebSocket.prototype.send = send
  desligarContas(open.splice(0))
})

const text = (body: string): Payload => ({ t: "message", id: crypto.randomUUID(), body, sentAt: 1, mentions: [], attachments: [] })
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const times = (who: ContaDeTeste, channel: string, body: string): number =>
  (who.vault.contents.history[channel] ?? []).filter((m) => (m.payload as { body?: string }).body === body).length

interface Frame {
  t: string
  kind?: string
  ref?: string
  channel?: string
}

/** Answers the next frame `match` accepts with `answer`, in place of the server. */
function intercept(match: (frame: Frame) => boolean, answer: (frame: Frame) => unknown): () => boolean {
  let done = false
  WebSocket.prototype.send = function (this: WebSocket, data) {
    const frame = typeof data === "string" ? (JSON.parse(data) as Frame) : null
    if (!done && frame !== null && match(frame)) {
      done = true
      setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(answer(frame)) })), 5)
      return
    }
    send.call(this, data)
  }
  return () => done
}

/** The app's own sends after a join (the profile, the room state) are over: none for 2 s. On a slow machine they come late, and `intercept` would refuse one of them. */
async function quiet(): Promise<void> {
  const send = WebSocket.prototype.send
  let last = Date.now()
  WebSocket.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
    if (typeof data === "string" && data.includes('"t":"channel.send"')) last = Date.now()
    send.call(this, data)
  }
  await ate(() => Date.now() - last > 2_000, "the app's own sends are over", 30_000)
  WebSocket.prototype.send = send
}

describe("a send held for its rate, and the connection drops meanwhile (H-5)", () => {
  it("goes out on the next connection, once, and before what was said after it", async () => {
    const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(ana, bruno)
    const channel = await canalComTodos(server, ana, [bruno])
    await quiet()
    const refused = intercept(
      (f) => f.t === "channel.send" && f.kind === "application",
      (f) => ({ t: "channel.rejected", channel: f.channel, reason: "rate-limited", ref: f.ref, retryAfterMs: 1_500 }),
    )
    await ana.session.send(channel, text("primeira"))
    await ate(refused, "the server refused it")
    await ate(() => ana.session.ritmoDosEnvios().porRepetir === 1, "it waits in the queue")
    ana.session.disconnect()
    await wait(3_000)
    expect(ana.session.ritmoDosEnvios().porRepetir).toBe(1)
    await ana.session.connect()
    await ana.session.send(channel, text("segunda"))
    await ate(() => times(bruno, channel, "segunda") === 1, "Bruno reads the second", 15_000)
    await wait(1_500)
    expect(times(bruno, channel, "primeira")).toBe(1)
    const bodies = (bruno.vault.contents.history[channel] ?? []).map((m) => (m.payload as { body?: string }).body)
    expect(bodies.indexOf("primeira")).toBeLessThan(bodies.indexOf("segunda"))
    expect(ana.session.ritmoDosEnvios().porRepetir).toBe(0)
  }, 90_000)

  it("stays with the outbox when the outbox keeps it: one sender, never two", async () => {
    const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(ana, bruno)
    const channel = await canalComTodos(server, ana, [bruno])
    await quiet()
    const refused = intercept(
      (f) => f.t === "channel.send" && f.kind === "application",
      (f) => ({ t: "channel.rejected", channel: f.channel, reason: "rate-limited", ref: f.ref, retryAfterMs: 1_500 }),
    )
    await ana.session.send(channel, text("kept"))
    await ate(refused, "the server refused it")
    await ate(() => ana.session.ritmoDosEnvios().porRepetir === 1, "it waits in the queue")
    ana.session.heldByOutbox = (_channel, payload) => (payload as { body?: string }).body === "kept"
    ana.session.disconnect()
    await ana.session.connect()
    await ana.session.send(channel, text("later"))
    await ate(() => times(bruno, channel, "later") === 1, "Bruno reads the later one", 15_000)
    await wait(2_500)
    expect(times(bruno, channel, "kept")).toBe(0)
    expect(ana.session.ritmoDosEnvios().porRepetir).toBe(0)
  }, 90_000)

  it("another send waiting behind it does not hang the app when the connection comes back (R3-01)", async () => {
    const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(ana, bruno)
    const channel = await canalComTodos(server, ana, [bruno])
    await quiet()
    const refused = intercept(
      (f) => f.t === "channel.send" && f.kind === "application",
      (f) => ({ t: "channel.rejected", channel: f.channel, reason: "rate-limited", ref: f.ref, retryAfterMs: 1_500 }),
    )
    await ana.session.send(channel, { t: "message", id: crypto.randomUUID(), body: "held", sentAt: 1, mentions: [], attachments: [] })
    await ate(() => refused() && ana.session.ritmoDosEnvios().porRepetir === 1, "the send waits in the queue")
    const typing = ana.session.send(channel, { t: "typing", until: Date.now() + 5_000 }).catch(() => {})
    let last = Date.now()
    let stall = 0
    const beat = setInterval(() => {
      stall = Math.max(stall, Date.now() - last)
      last = Date.now()
    }, 20)
    try {
      ana.session.disconnect()
      await ana.session.connect()
      await ate(() => (bruno.vault.contents.history[channel] ?? []).some((m) => (m.payload as { body?: string }).body === "held"), "Bruno has it")
      await typing
    } finally {
      clearInterval(beat)
    }
    expect(stall).toBeLessThan(5_000)
    expect(bruno.vault.contents.history[channel]?.filter((m) => (m.payload as { body?: string }).body === "held")).toHaveLength(1)
  }, 60_000)
})

describe("a connect that is stopped while it reads the groups (H-6)", () => {
  for (const [name, stop] of [
    ["the tab that lost the account", (s: Session) => s.pararDeEscrever()],
    ["a disconnect", (s: Session) => s.disconnect()],
    ["a reset", (s: Session) => s.reset()],
  ] as const) {
    it(`${name}: no socket opens`, async () => {
      const [ana] = (await contasDeTeste(server, ["Ana"], { salaComum: false })) as [ContaDeTeste]
      open.push(ana)
      ana.session.disconnect()
      const Original = globalThis.WebSocket
      let opened = 0
      globalThis.WebSocket = new Proxy(Original, {
        construct(target, args) {
          opened++
          return Reflect.construct(target, args) as object
        },
      })
      try {
        const connecting = ana.session.connect()
        stop(ana.session)
        await expect(connecting).rejects.toThrow()
        await wait(200)
        expect(opened).toBe(0)
      } finally {
        globalThis.WebSocket = Original
      }
    }, 60_000)
  }

  it("a connect after the stop still connects", async () => {
    const [ana] = (await contasDeTeste(server, ["Ana"], { salaComum: false })) as [ContaDeTeste]
    open.push(ana)
    ana.session.disconnect()
    const first = ana.session.connect().catch(() => {})
    ana.session.disconnect()
    await ana.session.connect()
    await first
    expect(ana.session.connection).toBe("online")
  }, 60_000)
})

describe("a join by code (H-7)", () => {
  it("an admission that fails once is written down and tried again: the person enters", async () => {
    const [ana, bruno] = (await contasDeTeste(server, ["Ana", "Bruno"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(ana, bruno)
    const channel = await canalComTodos(server, ana, [])
    const { longa } = await ana.session.criarConvite(channel)
    const codes: string[] = []
    ana.session.on("status", (s) => s.code && codes.push(s.code))
    intercept(
      (f) => f.t === "channel.send" && f.kind === "handshake",
      (f) => ({ t: "channel.rejected", channel: f.channel, reason: "update-required", ref: f.ref }),
    )
    await bruno.session.redeemInvite(longa)
    await ate(() => codes.includes("invite-admit-failed"), "the failure is in the log", 20_000)
    await ate(() => bruno.session.channels.includes(channel), "Bruno is in", 20_000)
    expect(ana.session.membersOf(channel).map(String).sort()).toEqual([ana.address, bruno.address].sort())
  }, 90_000)

  it("the code of somebody who may not invite now lets nobody in", async () => {
    const [ana, carla] = (await contasDeTeste(server, ["Ana", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(ana, carla)
    const channel = await canalComTodos(server, ana, [])
    const { longa } = await ana.session.criarConvite(channel)
    // The right to invite went meanwhile.
    const may = ana.session.may.bind(ana.session)
    ana.session.may = (c, power, room) => power !== "convidar" && may(c, power, room)
    const codes: string[] = []
    ana.session.on("status", (s) => s.code && codes.push(s.code))
    await carla.session.redeemInvite(longa)
    await ate(() => codes.includes("invite-not-allowed") || codes.includes("member-joined"), "Ana heard the request", 20_000)
    expect(codes).not.toContain("member-joined")
    expect(ana.session.membersOf(channel).map(String)).not.toContain(carla.address)
  }, 90_000)
})
