import { describe, expect, it } from "vitest"
import * as format from "./format.js"
import { reportLog } from "./reportLog.js"

/*
 * A time no clock can show (B2-6, audit of 22/11/2026). The wire accepts any
 * whole number, and `Intl` throws `RangeError` beyond 8.64e15: one such message
 * took down every screen that drew it, as Error 901, again after each reload.
 */
const IMPOSSIBLE = [8.7e15, -8.7e15, Number.NaN, Number.POSITIVE_INFINITY]

describe("times no clock can show", () => {
  const formatters = Object.entries(format).filter(
    ([name, value]) => typeof value === "function" && /^(format|formatar)/.test(name) && (value as (...a: unknown[]) => unknown).length <= 2,
  ) as [string, (at: number, other?: number) => unknown][]

  it("are found in the formatters' module", () => {
    expect(formatters.map(([name]) => name)).toEqual(expect.arrayContaining(["formatarDia", "formatarDataEHora", "formatTime"]))
  })

  it.each(IMPOSSIBLE)("never throw from a formatter (%s)", (at) => {
    for (const [name, f] of formatters) {
      let result: unknown
      expect(() => (result = f(at, Date.now())), name).not.toThrow()
      if (typeof result === "string") expect(result.length, name).toBeLessThan(80)
    }
  })

  it("keep the log of a bug report readable", () => {
    expect(() => reportLog([{ at: 8.7e15, kind: "action", code: "x" }])).not.toThrow()
  })
})
