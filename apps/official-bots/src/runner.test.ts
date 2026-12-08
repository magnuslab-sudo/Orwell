import { OfficialBotsFile } from "@enclave/protocol"
import { afterEach, describe, expect, it, vi } from "vitest"
import { memoryStore } from "./state.js"
import { REAL_CLOCK } from "./plugin.js"
import { RateCap } from "./rateCap.js"
import { startHost } from "./runner.js"

afterEach(() => vi.useRealTimers())

describe("the send cap", () => {
  it("lets N sends per minute through, then waits for the oldest to age out", async () => {
    vi.useFakeTimers()
    const cap = new RateCap(3, REAL_CLOCK, Date.now)
    const done: number[] = []
    const start = Date.now()
    for (let i = 0; i < 5; i++) void cap.turn().then(() => done.push(Date.now() - start))
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toEqual([0, 0, 0])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(done).toEqual([0, 0, 0, 60_000, 60_000])
  })
})

describe("the host", () => {
  it("sends each post to every room of the entry, under one cap per community", async () => {
    vi.useFakeTimers()
    const requests: unknown[] = []
    const file = OfficialBotsFile.parse({
      version: 1,
      bots: [{ bot: "uptime", channel: "!c:x", rooms: ["a", "b"], name: "Status", settings: { checks: [{ name: "Site", url: "https://example.org/", failuresBeforeDown: 1 }] } }],
    })
    const host = startHost({
      file,
      outlet: { publicar: async (request) => (requests.push(request), { id: String(requests.length) }) },
      store: memoryStore(),
      fetch: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch,
      log: () => {},
      firstDelayMs: 0,
      perMinute: 1,
    })
    await vi.advanceTimersByTimeAsync(100)
    expect(requests).toEqual([{ channel: "!c:x", room: "a", text: "Down: Site (https://example.org/). HTTP 500, 1 failed checks in a row." }])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ room: "b" })
    await host.stop()
  })

  it("refuses a welcome bot without the session", () => {
    const file = OfficialBotsFile.parse({ version: 1, bots: [{ bot: "welcome", channel: "!c:x", name: "W", settings: { welcomeText: "Hi" } }] })
    expect(() => startHost({ file, outlet: { publicar: async () => ({ id: "1" }) }, store: memoryStore() })).toThrow(/needs the session/)
  })
})
