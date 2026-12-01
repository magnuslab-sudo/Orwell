import { describe, expect, it } from "vitest"
import type { VaultContents } from "../vault.js"
import { lacunasAMostrar, lacunasSaradas } from "./lacunas.js"

const contents = (seqs: number[]): VaultContents =>
  ({ history: { "!c:s": seqs.map((seq) => ({ seq, sender: "@a:s", at: 1, payload: { t: "message", id: `m${seq}`, body: "x" } })) } }) as unknown as VaultContents

describe("P-06 gaps (1.3.42)", () => {
  it("a gap heals when a stored entry now holds its seq", () => {
    expect(lacunasSaradas(contents([4, 7]), "!c:s", [{ seq: 5, minuto: 10 }, { seq: 7, minuto: 10 }], null)).toEqual([7])
  })

  it("a gap heals when a comparison with a member ended after it", () => {
    const lacunas = [{ seq: 5, minuto: 10 }, { seq: 9, minuto: 100 }]
    // Compared at minute 20: covers the gap of minute 10, not the one of minute 100.
    expect(lacunasSaradas(contents([]), "!c:s", lacunas, 20 * 60_000)).toEqual([5])
    // A comparison inside the same minute does not cover it.
    expect(lacunasSaradas(contents([]), "!c:s", lacunas, 10 * 60_000 + 30_000)).toEqual([])
  })

  it("the note shows only when no member answered, or in a direct", () => {
    expect(lacunasAMostrar([5], "por-comparar", false)).toEqual([])
    expect(lacunasAMostrar([5], "a-reparar", false)).toEqual([])
    expect(lacunasAMostrar([5], "igual", false)).toEqual([])
    expect(lacunasAMostrar([5], "sem-resposta", false)).toEqual([5])
    expect(lacunasAMostrar([5], "por-comparar", true)).toEqual([5])
  })
})
