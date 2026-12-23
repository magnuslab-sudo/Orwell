// @vitest-environment node
//
// `node`, like `convite-arranque.test.ts`: the file is read as text.
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * A browser with no Web Locks and no BroadcastChannel still has one writer (R1-42).
 *
 * In that mode nothing tells a tab that another one opened. Until 1.4.16 the
 * opening skipped the ownership record there, so two tabs both wrote the vault.
 * The record needs neither API: the newer tab claims it, and the older tab's
 * next write is refused in the same transaction (`vault-backend.selo.test.ts`
 * proves that refusal). So every new bridge claims it, whatever the protection.
 *
 * Read from the source: `main.tsx` runs the whole start-up when it is loaded.
 */
const source = readFileSync(new URL("./main.tsx", import.meta.url), "utf8")
const opening = source.slice(source.indexOf("function abrirAplicacao("), source.indexOf("function arrancarComoDono("))

describe("the ownership record with no protection between tabs (R1-42)", () => {
  it("the opening claims the record before it draws the app, on every protection", () => {
    expect(opening).toContain("ponte.assumirPosse(posse.id)")
    // The only draw with no claim is the bridge that already claimed.
    expect(opening).toMatch(/if \(!nova\) \{\s*desenharAplicacao\(ponte\)/)
    expect(opening).not.toContain('via === "nenhuma"')
  })

  it("there the older tab stops with a notice and does not reload: a reload would take the record back, and the two tabs would reload each other forever", () => {
    const lost = source.slice(source.indexOf("function perdeuAFicha("), source.indexOf("function mostrarFalhaDaFicha("))
    expect(lost).toMatch(/if \(motivo === "outro-dono" && !semProteccaoEntreSeparadores\(\)\) \{\s*void parado\.then\(\(\) => reloadPage\("outro-dono"\)\)/)
    expect(lost).toContain("strings.separadores.outroEscritor")
  })
})
