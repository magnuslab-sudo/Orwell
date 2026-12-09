import { directPath, isAncestor } from "ts-mls/treemath.js"
import { describe, expect, it } from "vitest"

/**
 * A node outside the tree (1.4.11, patch to ts-mls): `directPath` climbed past the root
 * for ever, pushing at each step, and an iPhone tab reached 16 GB and died while a device
 * caught up on its communities (e2e-sincronizar-telemovel.mjs on WebKit, sampled in
 * `firstMatchAncestor` < `applyUpdatePathSecret` < `processCommit`). Before the patch the
 * calls below never return (battery/red-first/ts-mls-directPath-fora-da-arvore-red.txt).
 */
describe("ts-mls directPath", () => {
  it("a node inside the tree: its path to the root, as RFC 9420 appendix C says", () => {
    expect(directPath(0, 4)).toEqual([1, 3])
    expect(directPath(4, 4)).toEqual([5, 3])
    expect(directPath(2, 2)).toEqual([1])
  })

  it("a node outside the tree throws at once, never loops", () => {
    // Three leaves (nodes 0 to 4): node 8 is a fifth leaf that is not there.
    expect(() => isAncestor(8, 1, 5)).toThrow("node is not in the tree")
    expect(() => directPath(14, 4)).toThrow("node is not in the tree")
    expect(() => directPath(-2, 4)).toThrow("node is not in the tree")
  })
})
