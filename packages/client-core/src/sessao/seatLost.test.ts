import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SeatLost, type SeatLoss } from "./seatLost.js"

const C = "!canal:s"
let cause: SeatLoss
let online: boolean
let did: string[]
let seat: SeatLost

beforeEach(() => {
  vi.useFakeTimers()
  cause = "lost"
  online = true
  did = []
  seat = new SeatLost({
    cause: () => cause,
    ask: () => did.push("ask"),
    drop: () => did.push("drop"),
    tell: () => did.push("tell"),
    log: () => {},
    online: () => online,
  })
})
afterEach(() => {
  seat.reset()
  vi.useRealTimers()
})

describe("a no-seat refusal, by cause (A-6)", () => {
  it("a voice group or the common room: nothing on the screen, nothing asked", () => {
    cause = "temporary"
    seat.refused(C)
    vi.advanceTimersByTime(300_000)
    expect(did).toEqual([])
  })

  it("left on another device: the leftover is dropped, once, when the server does not know the seat either", () => {
    cause = "left"
    seat.refused(C)
    seat.refused(C)
    vi.advanceTimersByTime(SeatLost.RECEIPT_MS)
    expect(did).toEqual(["ask", "drop"])
  })

  it("an exit older than a new seat takes nothing away", () => {
    cause = "left"
    seat.refused(C)
    seat.receipt(C)
    vi.advanceTimersByTime(300_000)
    expect(did).toEqual(["ask"])
  })

  it("a drop takes the clock with it: the next connection asks again and waits its own time (R3-03)", () => {
    seat.refused(C)
    vi.advanceTimersByTime(SeatLost.RECEIPT_MS - 100)
    seat.dropped()
    vi.advanceTimersByTime(200)
    expect(did).toEqual(["ask"])
    seat.refused(C)
    vi.advanceTimersByTime(SeatLost.RECEIPT_MS - 100)
    expect(did).toEqual(["ask", "ask"])
    vi.advanceTimersByTime(200)
    expect(did).toEqual(["ask", "ask", "tell"])
  })

  it("lost, and the server does not know the seat: asked once, then told once", () => {
    for (let i = 0; i < 20; i++) seat.refused(C)
    expect(did).toEqual(["ask"])
    vi.advanceTimersByTime(SeatLost.RECEIPT_MS)
    seat.refused(C)
    vi.advanceTimersByTime(300_000)
    expect(did).toEqual(["ask", "tell"])
  })

  it("lost, and the server takes the request: nothing on the screen", () => {
    seat.refused(C)
    seat.receipt(C)
    vi.advanceTimersByTime(300_000)
    expect(did).toEqual(["ask"])
  })

  it("the pairing window: asks until it ends, and says nothing when it does", () => {
    cause = "pairing"
    seat.refused(C)
    vi.advanceTimersByTime(SeatLost.PAIRING_EVERY_MS * 5)
    expect(did).toEqual(Array(6).fill("ask"))
    seat.receipt(C)
    vi.advanceTimersByTime(300_000)
    expect(did).toEqual(Array(6).fill("ask"))
  })

  it("a pairing that never ends is told in the end", () => {
    cause = "pairing"
    seat.refused(C)
    vi.advanceTimersByTime(SeatLost.PAIRING_EVERY_MS * SeatLost.PAIRING_TRIES)
    expect(did.filter((d) => d === "tell")).toHaveLength(1)
  })

  it("offline while it waits: silence is not an answer, and the next refusal looks again", () => {
    seat.refused(C)
    online = false
    vi.advanceTimersByTime(SeatLost.RECEIPT_MS)
    expect(did).toEqual(["ask"])
    online = true
    seat.refused(C)
    expect(did).toEqual(["ask", "ask"])
  })
})
