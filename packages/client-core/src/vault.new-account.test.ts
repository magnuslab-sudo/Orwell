import { describe, expect, it } from "vitest"
import { Vault, type VaultBackend } from "./vault.js"
import { VAULT_HOLDS_ACCOUNT } from "./contasDoAparelho.js"

/** A disk in memory with the rule of the real backends, and a gate to hold a write in flight. */
class Disk implements VaultBackend {
  readonly supportsOsProtection = false
  bytes: Uint8Array | null = null
  hold: Promise<void> | null = null
  async read(): Promise<Uint8Array | null> {
    return this.bytes?.slice() ?? null
  }
  async write(bytes: Uint8Array, _batch?: unknown, onlyIfEmpty = false): Promise<void> {
    await this.hold
    if (onlyIfEmpty && this.bytes) throw new Error(VAULT_HOLDS_ACCOUNT)
    this.bytes = bytes.slice()
  }
  async clear(): Promise<void> {
    this.bytes = null
  }
}

async function accountFile(name: string): Promise<Uint8Array> {
  const vault = new Vault(new Disk())
  await vault.create(`${name}-passphrase`)
  await vault.update((c) => {
    c.profile.displayName = name
  })
  return vault.exportVault()
}

describe("a new account never goes over one on this device (M-1)", () => {
  it("create refuses, and the open account stays open and on disk as it was", async () => {
    const disk = new Disk()
    const vault = new Vault(disk)
    await vault.create("passphrase-A")
    const before = disk.bytes!.slice()
    await expect(vault.create("passphrase-B")).rejects.toThrow(VAULT_HOLDS_ACCOUNT)
    expect(disk.bytes).toEqual(before)
    expect(vault.unlocked).toBe(true)
  })

  it("import refuses before it takes a seat in the account, and the bytes stay the same", async () => {
    const disk = new Disk()
    const vault = new Vault(disk)
    await vault.create("passphrase-A")
    vault.lock()
    const before = disk.bytes!.slice()
    let asked = 0
    const passagem = async () => {
      asked++
      return { versao: 1 }
    }
    await expect(vault.importVault(await accountFile("C"), "C-passphrase", { passagem })).rejects.toThrow(VAULT_HOLDS_ACCOUNT)
    expect(asked).toBe(0)
    expect(disk.bytes).toEqual(before)
    await vault.unlock("passphrase-A")
  })

  it("two windows with no lock between them: the second write is refused, for create, import and pairing", async () => {
    const file = await accountFile("C")
    for (const second of ["create", "import", "pairing"] as const) {
      const disk = new Disk()
      const one = new Vault(disk)
      const two = new Vault(disk)
      if (second === "pairing") {
        two.criarProvisorioPorSelar()
        await two.selarComPalavraPasseNova("passphrase-two")
      }
      let release!: () => void
      disk.hold = new Promise((resolve) => {
        release = resolve
      })
      // Both looked at an empty disk before either wrote.
      const first = one.create("passphrase-one")
      const other =
        second === "create" ? two.create("passphrase-two") : second === "import" ? two.importVault(file, "C-passphrase") : two.confirmarProvisorio()
      const results = Promise.allSettled([first, other])
      release()
      const settled = await results
      expect(settled.filter((r) => r.status === "fulfilled"), second).toHaveLength(1)
      const winner = settled[0]!.status === "fulfilled" ? "passphrase-one" : second === "import" ? "C-passphrase" : "passphrase-two"
      await new Vault(disk).unlock(winner)
    }
  })

  it("a change made while a refused first write is on its way does not write over the other account either", async () => {
    const disk = new Disk()
    const vault = new Vault(disk)
    vault.criarProvisorioPorSelar()
    await vault.selarComPalavraPasseNova("passphrase-two")
    let release!: () => void
    disk.hold = new Promise((resolve) => {
      release = resolve
    })
    const first = vault.confirmarProvisorio()
    const change = vault.update((c) => {
      c.profile.displayName = "late"
    })
    const results = Promise.allSettled([first, change])
    const other = new Uint8Array([1, 2, 3])
    disk.bytes = other
    release()
    await results
    expect(disk.bytes).toEqual(other)
  })

  it('"Merge accounts" still replaces the account: it is the one path the person confirms', async () => {
    const disk = new Disk()
    const vault = new Vault(disk)
    await vault.create("passphrase-A")
    await vault.criarProvisorio("passphrase-B")
    await vault.confirmarProvisorio()
    await new Vault(disk).unlock("passphrase-B")
  })

  it("after destroy, the device takes a new account", async () => {
    const disk = new Disk()
    const vault = new Vault(disk)
    await vault.create("passphrase-A")
    await vault.destroy()
    await vault.create("passphrase-B")
    await vault.update(() => {})
    await new Vault(disk).unlock("passphrase-B")
  })
})
