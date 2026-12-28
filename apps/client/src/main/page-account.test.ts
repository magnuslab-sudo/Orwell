import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("electron", () => ({ safeStorage: { isEncryptionAvailable: () => false } }))

import { ContasDoAparelho, Vault } from "@enclave/client-core"
import { PageAccount } from "./page-account.js"
import { DesktopVaultBackend } from "./vault-backend.js"

const kdf = async (passphrase: string): Promise<Uint8Array> => {
  const key = new Uint8Array(32)
  new TextEncoder().encodeInto(passphrase, key)
  return key
}
const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})
function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "page-account-"))
  folders.push(path)
  return path
}

/** The desktop with account A on it, and an empty account B just created and refused by the network. */
async function twoAccounts() {
  const root = folder()
  let list: string | null = null
  let backend!: DesktopVaultBackend
  const accounts = new ContasDoAparelho({
    lerLista: () => list,
    gravarLista: (text) => {
      list = text
    },
    estadoDaConta: async (id) => backend.estadoDaConta(id),
    largarConta: async (id) => backend.largarConta(id),
  })
  backend = new DesktopVaultBackend(root, accounts.activa)
  const vault = new Vault(backend, kdf)
  const page = new PageAccount({
    active: () => accounts.activa,
    destroy: async () => {
      await vault.destroy()
      await accounts.esquecerActiva()
      backend.usarConta(accounts.activa)
    },
  })
  await vault.create("passphrase-A")
  vault.lock()
  const ofA = (): string => readFileSync(join(root, "vault.enc")).toString("base64")
  const before = ofA()
  await accounts.acrescentar("A")
  backend.usarConta(accounts.activa)
  await vault.create("passphrase-B")
  return { vault, page, accounts, ofA, before }
}

describe("the account that was here survives a second account that failed (M-1)", () => {
  it("back, then the file of another account: refused, and the vault of A is the same byte for byte", async () => {
    const { vault, page, accounts, ofA, before } = await twoAccounts()
    const other = new Vault(new DesktopVaultBackend(folder()), kdf)
    await other.create("passphrase-C")
    const file = await other.exportVault()

    await page.delete()
    expect(accounts.activa).toBe("principal")
    expect(() => page.assertHere()).toThrow("there is no such account on this device")
    // The vault itself refuses too, with the page guard out of the way.
    page.reloaded()
    await expect(vault.importVault(file, "passphrase-C")).rejects.toThrow("this vault already holds an account")
    await expect(vault.create("passphrase-D")).rejects.toThrow("this vault already holds an account")
    expect(ofA()).toBe(before)
    await vault.unlock("passphrase-A")
  })

  it("back pressed twice, together or one after the other, deletes one account only", async () => {
    const { page, accounts, ofA, before } = await twoAccounts()
    await Promise.all([page.delete(), page.delete()])
    await page.delete()
    expect(accounts.activa).toBe("principal")
    expect(ofA()).toBe(before)
  })

  it("hands on what the person chose: this device, or every device (M-3)", async () => {
    const asked: string[] = []
    const page = new PageAccount({ active: () => "principal", destroy: async (reach) => void asked.push(reach) })
    await page.delete()
    await page.delete("everywhere")
    expect(asked).toEqual(["device", "everywhere"])
  })

  it("with one account, the page goes on: create, fail, back, as many times as it takes", async () => {
    const backend = new DesktopVaultBackend(folder())
    const vault = new Vault(backend, kdf)
    const page = new PageAccount({ active: () => "principal", destroy: () => vault.destroy() })
    for (let i = 0; i < 2; i++) {
      page.assertHere()
      await vault.create("passphrase")
      await page.delete()
      expect(await vault.exists()).toBe(false)
    }
  })
})
