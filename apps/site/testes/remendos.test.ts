import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"

/**
 * No desktop build without the patches of `patches/` (N-11). Only the server
 * image checked them; the installers are built on a machine of their own,
 * where `patch-package` can fail and still end with success.
 */
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
const VERIFICAR = join(RAIZ, "patches", "verificar.mjs")
const PATCHED = ["clientState.js", "secretTree.js", "crypto/implementation/default/makeNobleSignatureImpl.js"].map((f) => `node_modules/ts-mls/dist/src/${f}`)

let folder = ""
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe("the patches in node_modules", () => {
  it("are checked before the desktop build and by the gate", async () => {
    const { scripts } = JSON.parse(readFileSync(join(RAIZ, "apps/client/package.json"), "utf8")) as { scripts: { build: string } }
    expect(scripts.build).toBe("node ../../patches/verificar.mjs && electron-vite build")
    // @ts-expect-error plain JavaScript script, no declarations
    const { planoDoGate } = await import("../../../scripts/gate-lib.mjs")
    expect(planoDoGate()).toContainEqual(expect.objectContaining({ nome: "remendos", comando: ["node", "patches/verificar.mjs"] }))
  })

  it("pass from any folder, and an undone patch stops the build", () => {
    folder = mkdtempSync(join(tmpdir(), "orwell-patches-"))
    // From the folder the client builds in, not from the root.
    expect(execFileSync(process.execPath, [VERIFICAR], { cwd: join(RAIZ, "apps/client"), encoding: "utf8" })).toContain("remendos aplicados")

    for (const f of PATCHED) {
      mkdirSync(dirname(join(folder, f)), { recursive: true })
      cpSync(join(RAIZ, f), join(folder, f))
    }
    const check = () => spawnSync(process.execPath, [VERIFICAR, folder], { encoding: "utf8" })
    expect(check().status).toBe(0)
    const file = join(folder, PATCHED[0]!)
    writeFileSync(file, readFileSync(file, "utf8").replace("Object.values(grouped.remove).length >= 1", "Object.values(grouped.remove).length > 1"))
    const undone = check()
    expect(undone.status).toBe(1)
    expect(undone.stderr).toContain("REMENDO EM FALTA")
  })
})
