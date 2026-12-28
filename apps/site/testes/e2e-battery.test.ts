import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations.
import { BATTERY, choose, gaps, pathOf } from "../../../scripts/e2e-battery.mjs"

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")
interface Item { name: string; rest?: boolean }

describe("the e2e battery", () => {
  it("names scripts that exist, each once", () => {
    const names = (BATTERY as Item[]).map((i) => i.name)
    expect(new Set(names).size).toBe(names.length)
    // Two proofs live next to their plan, which a copy of this repository may not carry.
    for (const item of (BATTERY as Item[]).filter((i) => pathOf(i).startsWith("scripts/"))) expect(existsSync(join(REPO, pathOf(item))), item.name).toBe(true)
  })

  it("has the 22 scripts that did not run on 1.4.19 as a set of their own", () => {
    expect(choose({ set: "rest-1419" })).toHaveLength(22)
    expect(() => choose({ set: "other" })).toThrow(/no set/)
    expect(() => choose({ only: "e2e-explore,nope" })).toThrow(/nope/)
  })

  it("--missing leaves out what passed, and takes a red again", () => {
    const previous = { "e2e-explore": { estado: "passed" }, "e2e-push": { estado: "failed" } }
    const names = (choose({ missing: true, previous }) as Item[]).map((i) => i.name)
    expect(names).not.toContain("e2e-explore")
    expect(names).toContain("e2e-push")
  })

  it("a script that did not run, or was left out without a reason, is a gap", () => {
    const scripts = Object.fromEntries((BATTERY as Item[]).map((i) => [i.name, { estado: "passed" } as Record<string, string>]))
    expect(gaps({ scripts })).toEqual([])
    scripts["e2e-push"] = { estado: "skipped", reason: "no WebKit on this machine" }
    expect(gaps({ scripts })).toEqual([])
    scripts["e2e-push"] = { estado: "skipped" }
    delete scripts["medir-setup"]
    expect(gaps({ scripts })).toEqual(["e2e-push: skipped", "medir-setup: did not run"])
    expect(gaps(undefined)).toHaveLength(BATTERY.length)
  })
})
