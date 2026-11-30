// @vitest-environment node
//
// Node, like `convite-arranque.test.ts`: under jsdom `import.meta.url` stops being a `file:`.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * Every reload goes through `reloadPage(reason)` (`packages/ui/src/lib/reloadPage.ts`):
 * the reason goes into the unclean-exit mark first, and the loop breaker counts
 * the automatic ones. A bare `location.reload()` anywhere else would skip both.
 */
const WEB = fileURLToPath(new URL(".", import.meta.url))
const UI = fileURLToPath(new URL("../../../packages/ui/src", import.meta.url))

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === "testes" ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe("reloads go through reloadPage", () => {
  it("no bare location.reload() outside reloadPage.ts", () => {
    const bare = [...sources(WEB), ...sources(UI)].filter(
      (path) => !path.endsWith("reloadPage.ts") && /location\.reload\(\)/.test(readFileSync(path, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")),
    )
    expect(bare).toEqual([])
  })

  it("main.tsx names each of its automatic reasons", () => {
    const main = readFileSync(join(WEB, "main.tsx"), "utf8")
    for (const reason of ["outro-dono", "cedido", "espera-ao-retomar", "retomar-falhou", "retomar-sem-ponte", "retomar-recusado"]) {
      expect(main).toContain(`reloadPage("${reason}")`)
    }
    for (const reason of ["update-banner", "outro-escritor-banner", "outro-separador"]) expect(main).toContain(`reloadPage("${reason}")`)
  })
})
