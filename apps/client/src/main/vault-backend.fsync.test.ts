import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * The vault file reaches the disk before it takes its name (1.4.17).
 *
 * `writeFileSync` then `renameSync` is atomic against a crash of the app, not
 * against a power cut: the rename can be on disk while the data is not, and
 * the vault or a group record comes back empty or cut, with the keys and the
 * MLS state in it. The order must be: write, `fsync` the file, close, rename,
 * and on POSIX `fsync` the folder, which is where the rename lives.
 */

vi.mock("electron", () => ({ safeStorage: { isEncryptionAvailable: () => false } }))

const passos = vi.hoisted(() => [] as string[])
const falha = vi.hoisted(() => ({ noFsync: null as NodeJS.ErrnoException | null }))

function registar(original: typeof import("node:fs")): typeof import("node:fs") {
  const abertos = new Map<number, string>()
  const nome = (caminho: unknown): string => String(caminho).split("/").at(-1) ?? ""
  return {
    ...original,
    openSync: ((...args: Parameters<typeof original.openSync>) => {
      const fd = original.openSync(...args)
      abertos.set(fd, nome(args[0]))
      passos.push(`open:${nome(args[0])}:${String(args[1])}`)
      return fd
    }) as typeof original.openSync,
    writeSync: ((...args: Parameters<typeof original.writeSync>) => {
      passos.push(`write:${abertos.get(args[0] as number)}`)
      return (original.writeSync as (...a: unknown[]) => number)(...args)
    }) as typeof original.writeSync,
    fsyncSync: ((fd: number) => {
      passos.push(`fsync:${abertos.get(fd)}`)
      if (falha.noFsync) throw falha.noFsync
      original.fsyncSync(fd)
    }) as typeof original.fsyncSync,
    closeSync: ((fd: number) => {
      passos.push(`close:${abertos.get(fd)}`)
      original.closeSync(fd)
    }) as typeof original.closeSync,
    renameSync: ((de: string, para: string) => {
      passos.push(`rename:${nome(de)}>${nome(para)}`)
      original.renameSync(de, para)
    }) as typeof original.renameSync,
    writeFileSync: ((...args: Parameters<typeof original.writeFileSync>) => {
      passos.push(`writeFile:${nome(args[0])}`)
      return (original.writeFileSync as (...a: unknown[]) => void)(...args)
    }) as typeof original.writeFileSync,
  }
}
vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>()
  const falso = registar(real)
  return { ...falso, default: falso }
})

const { escreverInteiro } = await import("./vault-backend.js")

const pastas: string[] = []
afterEach(() => {
  passos.length = 0
  falha.noFsync = null
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
})

function pasta(): string {
  const nova = mkdtempSync(join(tmpdir(), "orwell-fsync-"))
  pastas.push(nova)
  passos.length = 0
  return nova
}

describe("escreverInteiro: the data is on disk before the rename", () => {
  it("writes, syncs the file, closes it, renames, and then syncs the folder", () => {
    const onde = pasta()
    const nomeDaPasta = onde.split("/").at(-1)!
    escreverInteiro(join(onde, "vault.enc"), new Uint8Array([1, 2, 3]))
    expect(new Uint8Array(readFileSync(join(onde, "vault.enc")))).toEqual(new Uint8Array([1, 2, 3]))
    const ordem = passos.filter((passo) => !passo.startsWith("open:") || passo.includes("vault.enc.tmp"))
    expect(ordem.slice(0, 5)).toEqual([
      expect.stringMatching(/^open:vault\.enc\.tmp:/),
      "write:vault.enc.tmp",
      "fsync:vault.enc.tmp",
      "close:vault.enc.tmp",
      "rename:vault.enc.tmp>vault.enc",
    ])
    if (process.platform !== "win32") expect(passos.slice(passos.indexOf("rename:vault.enc.tmp>vault.enc"))).toContain(`fsync:${nomeDaPasta}`)
    expect(passos.some((passo) => passo.startsWith("writeFile:"))).toBe(false)
  })

  it("a second write replaces the first, whole", () => {
    const onde = pasta()
    escreverInteiro(join(onde, "vault.enc"), new Uint8Array(4096).fill(7))
    escreverInteiro(join(onde, "vault.enc"), new Uint8Array([9]))
    expect(new Uint8Array(readFileSync(join(onde, "vault.enc")))).toEqual(new Uint8Array([9]))
  })

  it("a full disk at the sync is still \"vault storage is full\", the temporary file goes, and the old vault stays", () => {
    const onde = pasta()
    escreverInteiro(join(onde, "vault.enc"), new Uint8Array([1]))
    falha.noFsync = Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" })
    expect(() => escreverInteiro(join(onde, "vault.enc"), new Uint8Array([2]))).toThrow("vault storage is full")
    falha.noFsync = null
    expect(new Uint8Array(readFileSync(join(onde, "vault.enc")))).toEqual(new Uint8Array([1]))
    expect(() => readFileSync(join(onde, "vault.enc.tmp"))).toThrow()
  })
})
