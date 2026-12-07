import { describe, expect, it } from "vitest"
import { DEVICE_STAMP_AHEAD_MAX_MS, nextStamp, STAMP_AHEAD_MAX_MS, stampWithinBound, stampWithinDeviceBound } from "./stamps.js"

const HOUR = 3_600_000
const NOW = 1_800_000_000_000

/**
 * Honest devices with a wrong clock keep working (1.4.7, regression of U4).
 * The bound must stop only far-future stamps meant to freeze state. A device
 * clock one hour late, or a stamp written by a device two hours ahead, is honest.
 */
describe("author stamps: honest devices with a wrong clock keep working", () => {
  it("a device one hour late builds on the held stamp, so its write still wins", () => {
    expect(nextStamp(NOW, NOW - HOUR)).toBe(NOW + 1)
  })

  it("a write over a stamp from a device two hours ahead builds on it", () => {
    expect(nextStamp(NOW + 2 * HOUR, NOW)).toBe(NOW + 2 * HOUR + 1)
  })

  it("a far-future held stamp is not built on", () => {
    expect(nextStamp(Number.MAX_SAFE_INTEGER, NOW)).toBe(NOW)
    expect(nextStamp(NOW + DEVICE_STAMP_AHEAD_MAX_MS, NOW)).toBe(NOW)
  })

  it("the device bound takes a stamp two hours ahead and refuses one more than a day ahead", () => {
    expect(stampWithinDeviceBound(NOW + 2 * HOUR, NOW)).toBe(true)
    expect(stampWithinDeviceBound(NOW + DEVICE_STAMP_AHEAD_MAX_MS, NOW)).toBe(true)
    expect(stampWithinDeviceBound(NOW + DEVICE_STAMP_AHEAD_MAX_MS + 1, NOW)).toBe(false)
    expect(DEVICE_STAMP_AHEAD_MAX_MS).toBeLessThanOrEqual(24 * HOUR)
  })

  it("the em bound covers a build on a stamp from a device one hour ahead, sent by a device one hour late", () => {
    // The server takes `em` within one hour of its clock either way.
    const held = NOW + HOUR
    const em = NOW - HOUR
    expect(stampWithinBound(held + 1, em)).toBe(true)
    expect(stampWithinBound(em + STAMP_AHEAD_MAX_MS + 1, em)).toBe(false)
  })
})
