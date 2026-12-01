import { beforeEach, describe, expect, it } from "vitest"
import { IdbFalso } from "./testes/idb-falso.js"
import { BrowserVaultBackend, RECUSA_DE_ESCRITA } from "./vault-backend.js"

/**
 * The outbox records on the web (1.3.42, P-01): in the vault's store, written
 * apart from the vault, behind the same seal and ownership check.
 */

let idb: IdbFalso

beforeEach(() => {
  idb = new IdbFalso()
  ;(globalThis as { indexedDB?: unknown }).indexedDB = idb.indexedDB
})

const b = (n: number): Uint8Array => new Uint8Array([n, n, n])

describe("the outbox records on the web", () => {
  it("are written, listed, read and deleted per account, without a vault write", async () => {
    const principal = new BrowserVaultBackend()
    const outra = new BrowserVaultBackend({ conta: "c0ffee00c0ffee00" })
    await principal.write(b(1))
    await principal.caixa.gravar("caixa.m1", b(10))
    await outra.caixa.gravar("caixa.m1", b(20))
    expect(await principal.caixa.listar()).toEqual(["caixa.m1"])
    expect(await principal.caixa.ler("caixa.m1")).toEqual(b(10))
    expect(await outra.caixa.ler("caixa.m1")).toEqual(b(20))
    // The vault and the group records do not see them.
    expect(await principal.read()).toEqual(b(1))
    expect(await principal.grupos.listar()).toEqual([])
    await principal.caixa.apagar("caixa.m1")
    expect(await principal.caixa.listar()).toEqual([])
    expect(await outra.caixa.listar()).toEqual(["caixa.m1"])
  })

  it("a tab that is not the owner writes no record", async () => {
    const backend = new BrowserVaultBackend()
    await backend.assumirPosse("eu")
    await backend.caixa.gravar("caixa.m1", b(10))
    const intrusa = new BrowserVaultBackend()
    await intrusa.assumirPosse("outra")
    await expect(backend.caixa.gravar("caixa.m2", b(11))).rejects.toThrow(RECUSA_DE_ESCRITA)
    await expect(backend.caixa.apagar("caixa.m1")).rejects.toThrow(RECUSA_DE_ESCRITA)
    expect(await intrusa.caixa.listar()).toEqual(["caixa.m1"])
  })

  it("pagehide: a record write in flight finishes before the seal, and none passes after it", async () => {
    const backend = new BrowserVaultBackend()
    await backend.assumirPosse("eu")
    // The person sends, and the page goes at once: the write was already started.
    const emCurso = backend.caixa.gravar("caixa.m1", b(10))
    await backend.escritasAcabadas()
    backend.selar()
    await emCurso
    expect(await backend.caixa.ler("caixa.m1")).toEqual(b(10))
    await expect(backend.caixa.gravar("caixa.m2", b(11))).rejects.toThrow(RECUSA_DE_ESCRITA)
  })

  it("deleting the account deletes its outbox, and only its", async () => {
    const principal = new BrowserVaultBackend()
    const outra = new BrowserVaultBackend({ conta: "c0ffee00c0ffee00" })
    await principal.caixa.gravar("caixa.m1", b(10))
    await outra.caixa.gravar("caixa.m1", b(20))
    await principal.clear()
    expect(await principal.caixa.listar()).toEqual([])
    expect(await outra.caixa.listar()).toEqual(["caixa.m1"])
  })
})
