import { describe, expect, it } from "vitest"
import type { ItemDeMediaDoIrmao } from "../vault.js"
import { ordemDoItem } from "./historico.js"

/**
 * The order of the media a new device asks a sibling for (27/11/2026). Portraits are
 * small and show on every list: before, they came after every video, and a phone that
 * does not stay on for hours showed initials for most members.
 */
describe("the order of the sibling media plan", () => {
  it("portraits come before videos in the sibling plan", () => {
    const itens = [{ v: "video1" }, { a: "@bruno:x", at: 5 }, { c: "!c", e: "1|x" }, { v: "video2" }, { a: "@carla:x", at: 6 }] as unknown as ItemDeMediaDoIrmao[]
    // The same sort as the plan (`#aoListaDeMedia`).
    const ordem = [...itens].sort((a, b) => ordemDoItem(a) - ordemDoItem(b))
    expect(ordem.map((item) => ("c" in item ? "c" : "a" in item ? "a" : "v"))).toEqual(["c", "a", "a", "v", "v"])
  })
})
