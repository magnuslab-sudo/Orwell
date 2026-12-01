import { describe, expect, it } from "vitest"
import { tirarDaFila, usoDoCanal } from "./filaDaRecuperacao.js"

describe("recovery queue (P-05)", () => {
  it("a channel counts by its own read mark and its rooms'", () => {
    expect(usoDoCanal({ "!a": 5, "!a\u001fsala": 9, "!ab\u001fsala": 20 }, "!a")).toBe(9)
    expect(usoDoCanal({}, "!a")).toBe(-1)
  })

  it("takes the most recently used channel first; ties keep the queue order", () => {
    const fila = ["!a", "!b", "!c"]
    expect(tirarDaFila(fila, { "!b": 3 })).toBe("!b")
    expect(fila).toEqual(["!a", "!c"])
    expect(tirarDaFila(fila, {})).toBe("!a")
    expect(tirarDaFila(fila, {})).toBe("!c")
    expect(tirarDaFila(fila, {})).toBeUndefined()
  })

  it("a channel opened while the queue drains goes next (the marks are read at each pick)", () => {
    const fila = ["!a", "!b", "!c", "!d"]
    const lidas: Record<string, number> = { "!a": 10 }
    expect(tirarDaFila(fila, lidas)).toBe("!a")
    // The person opens a room of !d now.
    lidas["!d\u001fgeral"] = 100
    expect(tirarDaFila(fila, lidas)).toBe("!d")
    expect(tirarDaFila(fila, lidas)).toBe("!b")
  })
})
