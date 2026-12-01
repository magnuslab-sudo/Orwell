import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("electron", () => ({ safeStorage: { isEncryptionAvailable: () => false } }))

const { DesktopVaultBackend } = await import("./vault-backend.js")

/** The outbox records on the desktop (1.3.42, P-01): one file each in `<account folder>/caixa/`, owner only. */

const pastas: string[] = []
afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
})
function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), "orwell-caixa-"))
  pastas.push(p)
  return p
}
const b = (n: number): Uint8Array => new Uint8Array([n, n, n])

describe("the outbox records on the desktop", () => {
  it("are one file each, owner only, per account, apart from the vault", async () => {
    const raiz = pasta()
    const principal = new DesktopVaultBackend(raiz)
    const outra = new DesktopVaultBackend(raiz, "c0ffee00c0ffee00")
    await principal.caixa.gravar("caixa.m/1", b(10))
    await outra.caixa.gravar("caixa.m/1", b(20))
    expect(await principal.caixa.listar()).toEqual(["caixa.m/1"])
    expect(await principal.caixa.ler("caixa.m/1")).toEqual(b(10))
    expect(await outra.caixa.ler("caixa.m/1")).toEqual(b(20))
    const ficheiro = join(raiz, "caixa", `${encodeURIComponent("caixa.m/1")}.caixa`)
    if (process.platform !== "win32") expect(statSync(ficheiro).mode & 0o777).toBe(0o600)
    expect(existsSync(join(raiz, "vault.enc"))).toBe(false)
    await principal.caixa.apagar("caixa.m/1")
    expect(await principal.caixa.listar()).toEqual([])
    expect(await outra.caixa.listar()).toEqual(["caixa.m/1"])
  })

  it("deleting the account deletes its outbox", async () => {
    const principal = new DesktopVaultBackend(pasta())
    await principal.caixa.gravar("caixa.m1", b(10))
    await principal.clear()
    expect(await principal.caixa.listar()).toEqual([])
  })
})
