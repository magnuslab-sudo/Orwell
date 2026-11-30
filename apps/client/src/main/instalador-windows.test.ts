import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// The Windows installer must never delete files that Orwell did not install.
// See the "Never delete files that Orwell did not install" block in
// `recursos/installer.nsh`. These checks read the script; the real proof is
// the Windows test in .github/scripts/test-windows-installer.ps1.

const CLIENTE = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const SCRIPT = readFileSync(join(CLIENTE, "recursos", "installer.nsh"), "utf8")

/** The body of `!macro NAME ... !macroend`. */
function macro(nome: string): string {
  const inicio = SCRIPT.search(new RegExp(`^\\s*!macro ${nome}\\b`, "m"))
  expect(inicio, `!macro ${nome}`).toBeGreaterThanOrEqual(0)
  const fim = SCRIPT.indexOf("!macroend", inicio)
  return SCRIPT.slice(inicio, fim)
}

const NOMES: Record<string, string> = {
  "${APP_EXECUTABLE_FILENAME}": "Orwell.exe",
  "${UNINSTALL_FILENAME}": "Uninstall Orwell.exe",
}
const ENTRADAS = [...macro("orwellAppEntries").matchAll(/!insertmacro \$\{CB\} "([^"]+)" (file|dir)/g)].map(
  ([, nome = ""]) => (NOMES[nome] ?? nome).toLowerCase(),
)

/** An unpacked Windows build: ORWELL_WIN_UNPACKED, or the one from the last build. */
const UNPACKED = process.env.ORWELL_WIN_UNPACKED ?? join(CLIENTE, "..", "..", ".verify-data", "instaladores", "win-unpacked")

describe("the Windows installer keeps user files", () => {
  it("the uninstaller never removes the install folder recursively", () => {
    const remover = macro("customRemoveFiles")
    expect(remover).toMatch(/^\s*RMDir \$INSTDIR\s*$/m)
    expect(SCRIPT).not.toMatch(/RMDir\s+\/r\s+"?\$INSTDIR"?\s*$/m)
    expect(remover).toContain("!insertmacro orwellAppEntries orwellRemoveEntry")
  })

  it("the app-running hook still runs the stock check, then protects user files", () => {
    const hook = macro("customCheckAppRunning")
    const ordem = ["IS_POWERSHELL_AVAILABLE", "_CHECK_APP_RUNNING", "Call orwellPreserveUserFiles"].map((p) =>
      hook.indexOf(p),
    )
    expect(ordem.every((i) => i >= 0)).toBe(true)
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem)
  })

  it("user files go back at the end of the install, and when the old uninstaller fails", () => {
    expect(macro("customInstall")).toContain("Call orwellRestoreUserFiles")
    const check = macro("customUnInstallCheck")
    expect(check.indexOf("Call orwellRestoreUserFiles")).toBeLessThan(check.indexOf("Quit"))
  })

  it("lists the app entries once each", () => {
    expect(ENTRADAS).toContain("orwell.exe")
    expect(ENTRADAS).toContain("uninstall orwell.exe")
    expect(new Set(ENTRADAS).size).toBe(ENTRADAS.length)
  })

  it.skipIf(!existsSync(UNPACKED))("lists every top-level entry of the Windows build", () => {
    const naoListadas = readdirSync(UNPACKED).filter((nome) => !ENTRADAS.includes(nome.toLowerCase()))
    expect(naoListadas).toEqual([])
  })
})
