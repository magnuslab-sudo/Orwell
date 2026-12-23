import { beforeEach, describe, expect, it, vi } from "vitest"
import { IdbFalso } from "./testes/idb-falso.js"

/**
 * The tab key (R1-23): what `sessionStorage` holds is the vault key wrapped by a
 * key of this browser that cannot be exported. "Sign out" erases that key, so no
 * copy of the tab storage opens the vault again. A page that went away leaves a
 * short validity, so a reload still opens and a tab restored later does not.
 *
 * The vault and the session are stand-ins; the vault backend is the real one, on
 * the fake IndexedDB of `testes/`.
 */

const NAME = "enclave-session-key"
const VAULT_KEY = new Uint8Array(32).fill(7)
const opened: Uint8Array[] = []

vi.mock("@enclave/client-core", async (original) => ({
  ...(await original<typeof import("@enclave/client-core")>()),
  Call: class {
    on(): () => void {
      return () => {}
    }
    emit(): void {}
    rekey(): Promise<void> {
      return Promise.resolve()
    }
    async aplicarSomAoVivo(): Promise<void> {}
    readonly audio = { ligarPreferencias: () => () => {} }
  },
  Session: class {
    on(): () => void {
      return () => {}
    }
    async publicarPerfilPendente(): Promise<void> {}
    disconnect(): void {}
    reset(): void {}
    async drenarArmazem(): Promise<void> {}
    async flush(): Promise<void> {}
  },
  Vault: class {
    async abrirMemorizada(): Promise<boolean> {
      return false
    }
    async unlockWithKey(key: Uint8Array): Promise<void> {
      opened.push(key)
    }
    async unlock(): Promise<void> {}
    async esquecerSessao(): Promise<void> {}
    lock(): void {}
    exportSessionKey(): Uint8Array {
      return VAULT_KEY.slice()
    }
  },
}))
vi.mock("@enclave/crypto", () => ({ kindOf: () => "application" }))
vi.mock("./armazem-backend.js", () => ({ BrowserArmazemBackend: class {} }))

const { createBrowserBridge } = await import("./bridge.js")

const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))

beforeEach(() => {
  opened.length = 0
  sessionStorage.clear()
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new IdbFalso().indexedDB
  vi.useRealTimers()
})

describe("the tab key of the browser bridge (R1-23)", () => {
  it("the tab storage never holds the vault key in the clear", async () => {
    const bridge = createBrowserBridge()
    await bridge.vault.unlock("passphrase")
    const stored = sessionStorage.getItem(NAME)
    expect(stored).not.toBeNull()
    expect(stored).not.toContain(base64(VAULT_KEY))
  })

  it("a reload opens the vault with the same key and no passphrase", async () => {
    await createBrowserBridge().vault.unlock("passphrase")
    window.dispatchEvent(new Event("pagehide"))
    await createBrowserBridge().vault.unlock(null)
    expect(opened).toEqual([VAULT_KEY])
  })

  it('after "Sign out" on one tab, a copy of the tab storage of another tab opens nothing', async () => {
    const first = createBrowserBridge()
    await first.vault.unlock("passphrase")
    // A discarded tab: its storage is a copy from before the sign-out, and it hears no notice.
    const copy = sessionStorage.getItem(NAME) as string
    await first.vault.lock()
    expect(sessionStorage.getItem(NAME)).toBeNull()

    sessionStorage.setItem(NAME, copy)
    await expect(createBrowserBridge().vault.unlock(null)).rejects.toThrow("this vault needs a passphrase")
    expect(opened).toEqual([])
    // A copy that opens nothing does not stay.
    expect(sessionStorage.getItem(NAME)).toBeNull()
  })

  it("a tab restored after the validity asks for the passphrase", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(1_800_000_000_000)
    await createBrowserBridge().vault.unlock("passphrase")
    window.dispatchEvent(new Event("pagehide"))

    vi.setSystemTime(1_800_000_000_000 + 61_000)
    await expect(createBrowserBridge().vault.unlock(null)).rejects.toThrow("this vault needs a passphrase")
    expect(opened).toEqual([])
    expect(sessionStorage.getItem(NAME)).toBeNull()
  })

  it("a page that comes back into view keeps its key for a later reload", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(1_800_000_000_000)
    await createBrowserBridge().vault.unlock("passphrase")
    window.dispatchEvent(new Event("pagehide"))
    window.dispatchEvent(new Event("pageshow"))

    vi.setSystemTime(1_800_000_000_000 + 3_600_000)
    await createBrowserBridge().vault.unlock(null)
    expect(opened).toEqual([VAULT_KEY])
  })

  it("a key cached by an older version opens once and is wrapped at once", async () => {
    sessionStorage.setItem(NAME, base64(VAULT_KEY))
    await createBrowserBridge().vault.unlock(null)
    expect(opened).toEqual([VAULT_KEY])
    expect(sessionStorage.getItem(NAME)).not.toContain(base64(VAULT_KEY))
  })
})
