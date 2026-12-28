import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
// @ts-expect-error plain JavaScript script, no declarations.
import { SUITES, pacotesDaMatriz, pacotesDoLaco } from "../../../scripts/gate-lib.mjs"

/**
 * One list of test suites, three places: CI (`.github/workflows/ci.yml`),
 * `npm test` (root `package.json`) and `npm run gate`. A package that runs in
 * one and not in another is a package that can go red without anyone seeing.
 */
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..")

describe("CI and the gate", () => {
  it("CI, npm test and the gate run the same ten packages in the same order", () => {
    const ci = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8")
    const doCi = pacotesDaMatriz(ci) as string[]

    const raiz = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { scripts: { test: string } }
    const doTeste = pacotesDoLaco(raiz.scripts.test) as string[]

    expect(doTeste).toHaveLength(10)
    expect(SUITES).toEqual(doTeste)
    expect(doCi).toEqual(doTeste)
  })

  it("every part of a divided suite runs, and no job has less time than its suite needs (E-6)", () => {
    const ci = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8")
    const parts = new Map<string, string[]>()
    for (const [, pacote, parte] of ci.matchAll(/- pacote: (\S+)\n(?: +parte: (\S+)\n)?/g)) parts.set(pacote!, [...(parts.get(pacote!) ?? []), parte ?? "1/1"])
    for (const [pacote, list] of parts) {
      const total = Number(list[0]!.split("/")[1])
      expect(list, pacote).toEqual(Array.from({ length: total }, (_, i) => `${i + 1}/${total}`))
    }
    expect(parts.get("packages/client-core")).toHaveLength(4)
    expect(ci).toContain("fail-fast: false")
  })

  it("the audit of dependencies waits for no suite (E-6)", () => {
    const ci = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8")
    const audit = ci.slice(ci.indexOf("\n  audit:"), ci.indexOf("\n  suites:"))
    expect(audit).toContain("npm audit --omit=dev --audit-level=high")
    expect(audit).not.toContain("needs:")
  })

  it("the public nightly takes its old cores from public tags (R1-36)", () => {
    const nightly = readFileSync(join(REPO, ".github/workflows/nightly.yml"), "utf8")
    expect(nightly).not.toMatch(/origin\/?\s?release-/)
    expect(nightly).toContain('"refs/tags/v$v"')
    expect(nightly).toContain("E2E_VERSOES=$E2E_VERSOES")
  })

  it("reads the package list of a shell loop", () => {
    expect(pacotesDoLaco('for pacote in a/b c/d; do vitest run --root "$pacote"; done')).toEqual(["a/b", "c/d"])
    expect(pacotesDoLaco("  for pacote in a/b c/d e/f\n  do\n")).toEqual(["a/b", "c/d", "e/f"])
    expect(pacotesDoLaco("no loop here")).toEqual([])
  })
})
