import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The published app does not obey development variables (1.4.17).
 *
 * `ELECTRON_RENDERER_URL` made the window load that address instead of the
 * packaged interface, with the app's bridge, and opened `'unsafe-inline'` in
 * the script policy. `ENCLAVE_TRACE` opened the DevTools, a console that reads
 * the decrypted conversation. Any process of the same user can set a variable
 * before it starts the app. Both are read only when the app is not packaged.
 *
 * Read from the source, like `canais.test.ts` does: the main process cannot be
 * loaded in a test without an Electron.
 */
const fonte = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "index.ts"), "utf8")
/** Comments out: a comment may name the variable. */
const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

describe("the published desktop app and development variables (R1-30)", () => {
  it("ELECTRON_RENDERER_URL is read in one place, and only when the app is not packaged", () => {
    const leituras = codigo.match(/process\.env\.ELECTRON_RENDERER_URL/g) ?? []
    expect(leituras).toHaveLength(1)
    expect(codigo).toMatch(/const ORIGEM_DE_DESENVOLVIMENTO = app\.isPackaged \? undefined : process\.env\.ELECTRON_RENDERER_URL/)
  })

  it("the DevTools open only when the app is not packaged", () => {
    const aberturas = codigo.match(/^.*openDevTools\(.*$/gm) ?? []
    expect(aberturas.length).toBeGreaterThan(0)
    for (const linha of aberturas) expect(linha).toMatch(/!app\.isPackaged/)
  })
})

describe("the main process answers only the app window (R1-48)", () => {
  it("every request and every sync read goes through the sender check", () => {
    expect(codigo).toMatch(/ipcMain\.handle\(nome, embrulharErros\(onlyFromWindow\(window, /)
    expect(codigo).toMatch(/const responder = sincronoSoDaJanela\(/)
    expect(codigo).toMatch(/ipcMain\.on\(canal, responder\)/)
    // No other `handle` exists: a new one would skip the check.
    expect(codigo.match(/ipcMain\.handle\(/g) ?? []).toHaveLength(1)
  })
})

describe("the published desktop app and the console of the interface (R1-50)", () => {
  it("console lines of the interface go to stderr only when the app is not packaged", () => {
    const ouvintes = codigo.match(/^.*"console-message".*$/gm) ?? []
    expect(ouvintes).toHaveLength(1)
    expect(ouvintes[0]).toMatch(/if \(!app\.isPackaged\)/)
  })
})

describe("the Electron fuses of the published app (R1-30)", () => {
  const builder = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "electron-builder.yml"), "utf8").replace(/^\s*#.*$/gm, "")
  const bloco = /^electronFuses:\n((?:  .*\n)+)/m.exec(builder)?.[1] ?? ""
  const declarados = Object.fromEntries([...bloco.matchAll(/^  (\w+): (true|false)$/gm)].map((m) => [m[1], m[2] === "true"]))

  it("the packager closes run-as-Node, Node options and the debugger, and loads the app from its package only", () => {
    expect(declarados).toEqual({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      onlyLoadAppFromAsar: true,
    })
  })

  it("the script that reads the fuses of a built app expects the same list", async () => {
    // @ts-expect-error plain JavaScript script, no declarations: it is run by `node scripts/verificar-fusiveis.mjs`.
    const { FUSIVEIS } = (await import("../../../../scripts/verificar-fusiveis.mjs")) as { FUSIVEIS: Record<string, boolean> }
    expect(FUSIVEIS).toEqual(declarados)
  })
})

