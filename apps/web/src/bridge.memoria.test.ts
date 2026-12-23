import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * The session memory on the browser bridge (F1): the order of the silent attempt,
 * "Log out" forgetting BEFORE locking, and `navigator.storage.persist()` only on
 * iOS.
 */

const feito: string[] = []
let memorizada = false
/** A profile publish that never ends (a stalled socket), for the lock to cap. */
let publicacaoPresa = false

vi.mock("@enclave/client-core", async (original) => ({
  // The real module underneath: a new export of client-core that bridge.ts reads must not break every suite here.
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
    async publicarPerfilPendente(): Promise<void> {
      feito.push("publicar-perfil")
      if (publicacaoPresa) await new Promise<void>(() => {})
    }
    disconnect(): void {
      feito.push("desligar")
    }
    reset(): void {
      feito.push("esquecer-grupos")
    }
    async drenarArmazem(): Promise<void> {
      feito.push("drenar-armazem")
    }
  },
  Vault: class {
    async abrirMemorizada(): Promise<boolean> {
      feito.push("abrir-memorizada")
      return memorizada
    }
    async unlockWithKey(): Promise<void> {
      feito.push("abrir-com-chave-do-separador")
    }
    async unlock(): Promise<void> {
      feito.push("abrir-com-frase")
    }
    async memorizar(): Promise<void> {
      feito.push("memorizar")
      memorizada = true
    }
    async esquecerSessao(): Promise<void> {
      feito.push("esquecer-sessao")
      memorizada = false
    }
    lock(): void {
      feito.push("trancar")
    }
    exportSessionKey(): Uint8Array {
      return new Uint8Array(32).fill(1)
    }
  },
}))
vi.mock("@enclave/crypto", () => ({ kindOf: () => "application" }))
// The media store is born with the bridge; like the vault, without IndexedDB here.
vi.mock("./armazem-backend.js", () => ({ BrowserArmazemBackend: class {} }))
vi.mock("./vault-backend.js", () => ({
  BrowserVaultBackend: class {
    // A stand-in for the wrapping of the tab key (R1-23); the real one is proved in `bridge.tab-key.test.ts`.
    readonly tabKey = {
      wrap: async (key: Uint8Array) => ({ iv: new Uint8Array(12), wrapped: key }),
      unwrap: async (_iv: Uint8Array, wrapped: Uint8Array) => wrapped,
      erase: async () => {
        feito.push("apagar-chave-do-separador")
      },
    }
  },
}))

const { createBrowserBridge } = await import("./bridge.js")

beforeEach(() => {
  feito.length = 0
  memorizada = false
  sessionStorage.clear()
})

describe("a ponte do browser e a sessão memorizada", () => {
  it("a tentativa silenciosa tenta primeiro a memória, e com ela abre sem tocar no separador", async () => {
    memorizada = true
    const ponte = createBrowserBridge()
    await ponte.vault.unlock(null)
    expect(feito).toEqual(["abrir-memorizada"])
    // Leave the key in the tab so F5 doesn't read memory again.
    expect(sessionStorage.getItem("enclave-session-key")).not.toBeNull()
  })

  it("sem memória, cai na chave do separador; sem nenhuma das duas, pede a frase", async () => {
    const ponte = createBrowserBridge()
    await expect(ponte.vault.unlock(null)).rejects.toThrow("this vault needs a passphrase")
    expect(feito).toEqual(["abrir-memorizada"])
    feito.length = 0
    sessionStorage.setItem("enclave-session-key", btoa(String.fromCharCode(...new Uint8Array(32))))
    await ponte.vault.unlock(null)
    expect(feito).toEqual(["abrir-memorizada", "abrir-com-chave-do-separador"])
  })

  it('"Terminar sessão" esquece a sessão ANTES de desligar e trancar', async () => {
    memorizada = true
    const ponte = createBrowserBridge()
    await ponte.vault.lock()
    expect(feito.indexOf("esquecer-sessao")).toBe(0)
    // A waiting profile edit goes out while the socket is open; the blobs in the store queue reach the disk before locking.
    expect(feito).toEqual(["esquecer-sessao", "apagar-chave-do-separador", "publicar-perfil", "desligar", "esquecer-grupos", "drenar-armazem", "trancar"])
    expect(memorizada).toBe(false)
  })

  it("a profile publish that never ends holds the lock two seconds at most (1.3.26)", async () => {
    publicacaoPresa = true
    vi.useFakeTimers()
    try {
      const ponte = createBrowserBridge()
      let trancou = false
      const tranca = ponte.vault.lock().then(() => {
        trancou = true
      })
      await vi.advanceTimersByTimeAsync(1_999)
      expect(trancou).toBe(false)
      await vi.advanceTimersByTimeAsync(2)
      await tranca
      expect(feito.at(-1)).toBe("trancar")
    } finally {
      vi.useRealTimers()
      publicacaoPresa = false
    }
  })

  it("`memorizar(true)` memoriza e `memorizar(false)` esquece, sem trancar", async () => {
    const ponte = createBrowserBridge()
    await ponte.vault.memorizar?.(true)
    await ponte.vault.memorizar?.(false)
    expect(feito).toEqual(["memorizar", "esquecer-sessao"])
  })

  it("no iPhone pede `navigator.storage.persist()`; noutro browser não pergunta nada", async () => {
    const persist = vi.fn(async () => true)
    Object.defineProperty(navigator, "storage", { value: { persist }, configurable: true })
    const agente = vi.spyOn(navigator, "userAgent", "get")
    const ponte = createBrowserBridge()

    agente.mockReturnValue("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")
    await ponte.vault.memorizar?.(true)
    expect(persist).not.toHaveBeenCalled()

    agente.mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1")
    await ponte.vault.memorizar?.(true)
    expect(persist).toHaveBeenCalledTimes(1)
    agente.mockRestore()
  })

  it("persist requested after unlock on Android UA (A-105)", async () => {
    const persist = vi.fn(async () => true)
    Object.defineProperty(navigator, "storage", { value: { persist }, configurable: true })
    const agente = vi.spyOn(navigator, "userAgent", "get")
    const ponte = createBrowserBridge()

    agente.mockReturnValue("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36")
    memorizada = true
    await ponte.vault.unlock(null)
    expect(persist).toHaveBeenCalledTimes(1)
    await ponte.vault.unlock("frase")
    expect(persist).toHaveBeenCalledTimes(2)

    // Firefox on the desktop answers with a prompt: it is not asked.
    agente.mockReturnValue("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")
    await ponte.vault.unlock("frase")
    expect(persist).toHaveBeenCalledTimes(2)
    agente.mockRestore()
  })
})
