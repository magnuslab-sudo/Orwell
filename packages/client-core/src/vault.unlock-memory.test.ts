import { sha256 } from "@noble/hashes/sha2.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import { comCabecalho, semCabecalho } from "./cabecalhoDoCofre.js"
import { Vault, type DerivarChaveDoCofre, type VaultBackend } from "./vault.js"

/**
 * Opening the vault holds one copy of it at a time (unlock memory, 25/11/2026).
 *
 * Phones died in the "unlock" phase. Before the fix, `unlock` decoded the whole
 * file into a string, parsed it (the ciphertext as a second string), decoded the
 * base64 (a third copy) and kept all three alive through Argon2id and the
 * decryption; the gate's `estado()` parsed the whole file for one word.
 *
 * What is pinned here: during an opening no string of the whole FILE is built
 * (decoded or parsed), the plaintext is decoded once and parsed once, and the
 * gate's header read builds no string of the vault at all.
 */

// Each test makes a vault of a few MB: past 5 s on a machine that is also doing something else.
vi.setConfig({ testTimeout: 60_000 })

class Disk implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly supportsOsProtection = false
  async read(): Promise<Uint8Array | null> {
    return this.bytes
  }
  async write(bytes: Uint8Array): Promise<void> {
    this.bytes = bytes
  }
  async clear(): Promise<void> {
    this.bytes = null
  }
}

/** A cheap derivation: the tests are about copies, not about Argon2id. */
const cheapDerive: DerivarChaveDoCofre = async (frase, sal) => sha256(new Uint8Array([...new TextEncoder().encode(frase), ...sal]))

const PASSPHRASE = "a long passphrase for the test"
/** A vault of a few MB, so the whole-vault strings stand out from the envelope's. */
const LARGE = "é".repeat(400_000) + "🙂".repeat(100_000) + "x".repeat(1_000_000)

interface LargeStrings {
  decode: number[]
  parse: number[]
}

const originalDecode = TextDecoder.prototype.decode
const originalParse = JSON.parse

/** Counts every decoded string and every parsed text of at least `min` characters. */
function countLargeStrings(min: number): LargeStrings {
  const large: LargeStrings = { decode: [], parse: [] }
  TextDecoder.prototype.decode = function (this: TextDecoder, ...args: Parameters<TextDecoder["decode"]>): string {
    const text = originalDecode.apply(this, args)
    if (text.length >= min) large.decode.push(text.length)
    return text
  }
  JSON.parse = function (text: string, ...rest: unknown[]): unknown {
    if (typeof text === "string" && text.length >= min) large.parse.push(text.length)
    return (originalParse as (t: string, ...r: unknown[]) => unknown)(text, ...rest)
  } as typeof JSON.parse
  return large
}

afterEach(() => {
  TextDecoder.prototype.decode = originalDecode
  JSON.parse = originalParse
})

async function largeVault(): Promise<{ disk: Disk; vault: Vault; key: Uint8Array; size: number }> {
  const disk = new Disk()
  const vault = new Vault(disk, cheapDerive)
  await vault.create(PASSPHRASE)
  await vault.update((c) => {
    c.profile.displayName = "Ana"
    ;(c as unknown as { large: string }).large = LARGE
  })
  const key = vault.exportSessionKey()
  vault.lock()
  return { disk, vault, key, size: (disk.bytes as Uint8Array).length }
}

describe("opening the vault holds one copy of it at a time", () => {
  it("unlock: no string of the whole file, and the plaintext is decoded and parsed once", async () => {
    const { vault, size } = await largeVault()
    // Half the file: the plaintext text is ~3/4 of it, the file text all of it, the envelope a few hundred characters.
    const large = countLargeStrings(Math.floor(size / 2))
    await vault.unlock(PASSPHRASE)
    expect(large.decode.filter((n) => n >= size - 16)).toEqual([])
    expect(large.parse.filter((n) => n >= size - 16)).toEqual([])
    expect(large.decode).toHaveLength(1)
    expect(large.parse).toHaveLength(1)
    expect((vault.contents as unknown as { large: string }).large).toBe(LARGE)
    expect(vault.contents.profile.displayName).toBe("Ana")
  })

  it("unlockWithKey (remembered session, reload): the same bound", async () => {
    const { vault, key, size } = await largeVault()
    const large = countLargeStrings(Math.floor(size / 2))
    await vault.unlockWithKey(key)
    expect(large.decode).toHaveLength(1)
    expect(large.parse).toHaveLength(1)
    expect(large.decode[0]).toBeLessThan(size - 16)
    expect((vault.contents as unknown as { large: string }).large).toBe(LARGE)
  })

  it("the gate status reads the envelope and builds no string of the vault", async () => {
    const { vault } = await largeVault()
    const large = countLargeStrings(10_000)
    expect((await vault.estado()).protection).toBe("passphrase")
    expect(large).toEqual({ decode: [], parse: [] })
  })

  it("the key derivation runs with no string of the file built before it", async () => {
    const disk = new Disk()
    let largeBefore: LargeStrings | null = null
    let large: LargeStrings | null = null
    const derive: DerivarChaveDoCofre = async (frase, sal, p) => {
      if (large) largeBefore = { decode: [...large.decode], parse: [...large.parse] }
      return cheapDerive(frase, sal, p)
    }
    const vault = new Vault(disk, derive)
    await vault.create(PASSPHRASE)
    await vault.update((c) => {
      ;(c as unknown as { large: string }).large = LARGE
    })
    vault.lock()
    large = countLargeStrings(10_000)
    await vault.unlock(PASSPHRASE)
    expect(largeBefore).toEqual({ decode: [], parse: [] })
  })

  it("a file with another field order (not the one the app writes) still opens, by the old path", async () => {
    const { disk, size } = await largeVault()
    const file = JSON.parse(semCabecalho(disk.bytes as Uint8Array) as string) as Record<string, unknown>
    const { ciphertext, ...rest } = file
    disk.bytes = comCabecalho(JSON.stringify({ ciphertext, ...rest }))
    expect((disk.bytes as Uint8Array).length).toBe(size)
    const vault = new Vault(disk, cheapDerive)
    expect((await vault.estado()).protection).toBe("passphrase")
    await vault.unlock(PASSPHRASE)
    expect((vault.contents as unknown as { large: string }).large).toBe(LARGE)
  })

  it("a damaged base64 is a damaged vault, as before, and so is a wrong passphrase; the disk bytes are not touched", async () => {
    const { disk } = await largeVault()
    const good = disk.bytes as Uint8Array
    await expect(new Vault(disk, cheapDerive).unlock("another passphrase")).rejects.toThrow("wrong passphrase, or the vault is damaged")
    const damaged = new Uint8Array(good)
    const middle = new TextDecoder().decode(damaged.subarray(0, 200)).indexOf('"ciphertext":"') + 20
    damaged[middle] = "*".charCodeAt(0)
    disk.bytes = damaged
    await expect(new Vault(disk, cheapDerive).unlock(PASSPHRASE)).rejects.toThrow("wrong passphrase, or the vault is damaged")
    // The read never touches the disk bytes.
    disk.bytes = good
    const copy = new Uint8Array(good)
    await new Vault(disk, cheapDerive).unlock(PASSPHRASE)
    expect(disk.bytes).toEqual(copy)
  })
})
