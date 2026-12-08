import { describe, expect, it, vi } from "vitest"
import { OfficialBotEntry } from "@enclave/protocol"
import { readableDuration, transition, runCheck } from "./uptime.js"

const entry = OfficialBotEntry.parse({ bot: "uptime", channel: "!c:x", name: "Status", settings: { checks: [{ name: "Site", url: "https://example.org/", failuresBeforeDown: 3, successesBeforeUp: 2 }] } })
if (entry.bot !== "uptime") throw new Error("wrong bot")
const V = entry.settings.checks[0]!
const fresh = { state: "unknown" as const, failuresInARow: 0, successesInARow: 0 }

describe("the uptime bot", () => {
  it("says down only after the threshold, and once", () => {
    let state = fresh as Parameters<typeof transition>[0]
    const messages: string[] = []
    for (let i = 0; i < 5; i++) {
      const { after, message } = transition(state, { ok: false, ms: 10, reason: "HTTP 503" }, V, 1_000)
      state = after
      if (message) messages.push(message)
    }
    expect(messages).toEqual(["Down: Site (https://example.org/). HTTP 503, 3 failed checks in a row."])
  })

  it("says up again after the successes threshold, with the response time and how long it was down", () => {
    let state = { state: "down" as const, failuresInARow: 4, successesInARow: 0, since: 0 } as Parameters<typeof transition>[0]
    const first = transition(state, { ok: true, ms: 120 }, V, 30 * 60_000)
    expect(first.message).toBeUndefined()
    state = first.after
    const second = transition(state, { ok: true, ms: 95 }, V, 90 * 60_000)
    expect(second.message).toBe("Up again: Site (https://example.org/). Response in 95 ms. Down for 1 h 30 min.")
    expect(second.after.state).toBe("up")
  })

  it("a site that is up at start is not announced; one failure between successes says nothing", () => {
    let { after, message } = transition(fresh, { ok: true, ms: 50 }, V, 0)
    expect(message).toBeUndefined()
    ;({ after, message } = transition(after, { ok: false, ms: 50, reason: "x" }, V, 0))
    expect(message).toBeUndefined()
    ;({ message } = transition(after, { ok: true, ms: 50 }, V, 0))
    expect(message).toBeUndefined()
  })

  it("one check: 2xx and 3xx are up, 5xx and a timeout are down", async () => {
    const withStatus = (status: number) => vi.fn(async () => new Response(null, { status })) as unknown as typeof fetch
    expect((await runCheck(withStatus(204), "https://x/", 1000, Date.now)).ok).toBe(true)
    expect((await runCheck(withStatus(301), "https://x/", 1000, Date.now)).ok).toBe(true)
    expect(await runCheck(withStatus(500), "https://x/", 1000, Date.now)).toMatchObject({ ok: false, reason: "HTTP 500" })
    const slow = (async (_: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch
    expect(await runCheck(slow, "https://x/", 1000, Date.now)).toMatchObject({ ok: false, reason: "timeout after 1 s" })
    const refused = (async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch
    expect(await runCheck(refused, "https://x/", 1000, Date.now)).toMatchObject({ ok: false, reason: "connection failed" })
  })

  it("writes durations plainly", () => {
    expect(readableDuration(10_000)).toBe("1 min")
    expect(readableDuration(45 * 60_000)).toBe("45 min")
    expect(readableDuration(120 * 60_000)).toBe("2 h")
  })
})
