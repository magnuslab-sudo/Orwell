import { describe, expect, it } from "vitest"
import { PushAway } from "./pushAway.js"

function make(canSend = true, fails = false) {
  const sent: boolean[] = []
  const push = new PushAway<{ endpoint: string }>({
    canSend: () => canSend,
    send: (away) => {
      if (fails) throw new Error("socket closed")
      sent.push(away)
    },
  })
  return { push, sent }
}

describe("push.away (1.4.8)", () => {
  it("sends nothing without a subscription on this device", () => {
    const { push, sent } = make()
    push.set(true)
    expect(sent).toEqual([])
  })

  it("sends only on a change, and a new connection starts awake", () => {
    const { push, sent } = make()
    push.subscription = { endpoint: "https://push.example/1" }
    push.set(false)
    push.set(true)
    push.set(true)
    push.set(false)
    push.set(true)
    push.reset()
    push.set(false)
    push.set(true)
    expect(sent).toEqual([true, false, true, true])
  })

  it("sends nothing when the port says no, and never throws", () => {
    const blocked = make(false)
    blocked.push.subscription = { endpoint: "x" }
    blocked.push.set(true)
    expect(blocked.sent).toEqual([])
    const broken = make(true, true)
    broken.push.subscription = { endpoint: "x" }
    expect(() => broken.push.set(true)).not.toThrow()
  })
})
