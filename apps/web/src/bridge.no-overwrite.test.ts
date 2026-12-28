import { Vault, type DerivarChaveDoCofre } from "@enclave/client-core"
import { beforeEach, describe, expect, it } from "vitest"
import { createBrowserBridge, LISTA_DE_CONTAS, type PonteDoBrowser } from "./bridge.js"
import { BasesFalsas } from "./testes/idb-falso.js"
import { BrowserVaultBackend } from "./vault-backend.js"

/**
 * M-1 (1.4.20): on the web a new account never goes over one that is in this
 * browser, and never to a place that no screen reaches. The real bridge, vault
 * and list, with IndexedDB in memory.
 */
const derive: DerivarChaveDoCofre = async (passphrase) => {
  const key = new Uint8Array(32)
  new TextEncoder().encodeInto(passphrase, key)
  return key
}

beforeEach(() => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new BasesFalsas().indexedDB
  sessionStorage.clear()
  localStorage.clear()
})

const active = (): string => (JSON.parse(localStorage.getItem(LISTA_DE_CONTAS) ?? "null") as { activa: string } | null)?.activa ?? "principal"
/** A page load: a new bridge on the active account. `lock: false` is a browser with no protection between tabs. */
async function page(id: string, lock = true): Promise<PonteDoBrowser> {
  const bridge = createBrowserBridge({ backend: new BrowserVaultBackend({ conta: active() }), derivar: derive })
  if (lock) await bridge.assumirPosse(id)
  return bridge
}
async function fileOf(name: string): Promise<string> {
  let bytes: Uint8Array | null = null
  const vault = new Vault(
    { supportsOsProtection: false, read: async () => bytes, write: async (b) => void (bytes = b), clear: async () => void (bytes = null) },
    derive,
  )
  await vault.create(name)
  return new TextDecoder().decode(await vault.exportVault())
}
const vaultOf = async (account: string): Promise<Uint8Array | null> => new BrowserVaultBackend({ conta: account }).read()

describe("the accounts in this browser are never written over (M-1)", () => {
  it("a second account that failed, back twice, then a file or a new account: A stays, and nothing goes to a lost place", async () => {
    await (await page("one")).vault.create("passphrase-A")
    const before = await vaultOf("principal")
    await (await page("one-again")).contas!.acrescentar()
    const second = active()
    const onB = await page("two")
    await onB.vault.create("passphrase-B")
    // "Voltar", twice, with the page still here.
    await Promise.all([onB.vault.destroy(), onB.vault.destroy()])
    await onB.vault.destroy()
    expect(active()).toBe("principal")
    await expect(onB.vault.create("passphrase-B2")).rejects.toThrow("there is no such account on this device")
    await expect(onB.vault.import(await fileOf("C"), "C")).rejects.toThrow("there is no such account on this device")
    expect(await vaultOf(second)).toBeNull()

    // After the reload the page is A's: a file does not go over it, and A opens.
    const onA = await page("three")
    await expect(onA.vault.import(await fileOf("C"), "C")).rejects.toThrow("this vault already holds an account")
    await expect(onA.vault.create("passphrase-D")).rejects.toThrow("this vault already holds an account")
    expect(await vaultOf("principal")).toEqual(before)
    await onA.vault.unlock("passphrase-A")
  })

  it("two windows on the first screen, with no protection between tabs: the second is refused", async () => {
    const one = await page("one", false)
    const two = await page("two", false)
    const results = await Promise.allSettled([one.vault.create("passphrase-one"), two.vault.create("passphrase-two")])
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"])
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult
    expect((refused.reason as Error).message).toBe("this vault already holds an account")
  })

  it("the only account left, deleted, and a new one in its place: the next page load finds it", async () => {
    await (await page("one")).vault.create("passphrase-A")
    await (await page("two")).contas!.acrescentar()
    await (await page("three")).vault.create("passphrase-B")
    await (await page("four")).contas!.mudar("principal")
    await (await page("five")).vault.destroy()
    const last = await page("six")
    await last.vault.destroy()
    await last.vault.create("passphrase-C")
    await (await page("seven")).vault.unlock("passphrase-C")
  })
})
