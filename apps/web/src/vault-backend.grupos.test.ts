import { beforeEach, describe, expect, it } from "vitest"
import { IdbFalso } from "./testes/idb-falso.js"
import { BrowserVaultBackend, RECUSA_DE_ESCRITA } from "./vault-backend.js"

/**
 * The group records on the web (1.3.41): in the vault's own store, in the same
 * transaction as the vault, behind the same ownership check.
 */

let idb: IdbFalso

beforeEach(() => {
  idb = new IdbFalso()
  ;(globalThis as { indexedDB?: unknown }).indexedDB = idb.indexedDB
})

const b = (n: number): Uint8Array => new Uint8Array([n, n, n])

describe("the group records on the web", () => {
  it("are written with the vault, listed and read per account, and deleted by the write that no longer names them", async () => {
    const principal = new BrowserVaultBackend()
    const outra = new BrowserVaultBackend({ conta: "c0ffee00c0ffee00" })
    await principal.write(b(1), { gravar: [["0.!a:s", b(10)], ["0.!b:s", b(11)]], apagar: [] })
    await outra.write(b(2), { gravar: [["0.!a:s", b(20)]], apagar: [] })
    expect((await principal.grupos.listar()).sort()).toEqual(["0.!a:s", "0.!b:s"])
    expect(await outra.grupos.listar()).toEqual(["0.!a:s"])
    expect(await principal.grupos.ler("0.!b:s")).toEqual(b(11))
    expect(await outra.grupos.ler("0.!a:s")).toEqual(b(20))

    await principal.write(b(3), { gravar: [["1.!a:s", b(12)]], apagar: ["0.!a:s"] })
    expect((await principal.grupos.listar()).sort()).toEqual(["0.!b:s", "1.!a:s"])
    expect(await outra.grupos.listar()).toEqual(["0.!a:s"])
  })

  it("a refused write (another owner) writes neither the vault nor any record", async () => {
    const backend = new BrowserVaultBackend()
    await backend.assumirPosse("eu")
    await backend.write(b(1), { gravar: [["0.!a:s", b(10)]], apagar: [] })
    const intrusa = new BrowserVaultBackend()
    await intrusa.assumirPosse("outra")
    await expect(backend.write(b(2), { gravar: [["1.!a:s", b(11)]], apagar: ["0.!a:s"] })).rejects.toThrow(RECUSA_DE_ESCRITA)
    expect(await intrusa.grupos.listar()).toEqual(["0.!a:s"])
    expect(await intrusa.read()).toEqual(b(1))
  })

  it("deleting the account deletes its records too, and only its", async () => {
    const principal = new BrowserVaultBackend()
    const outra = new BrowserVaultBackend({ conta: "c0ffee00c0ffee00" })
    await principal.write(b(1), { gravar: [["0.!a:s", b(10)]], apagar: [] })
    await outra.write(b(2), { gravar: [["0.!a:s", b(20)]], apagar: [] })
    await principal.clear()
    expect(await principal.grupos.listar()).toEqual([])
    expect(await outra.grupos.listar()).toEqual(["0.!a:s"])
  })
})
