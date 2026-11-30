import { afterEach, describe, expect, it, vi } from "vitest"
import { appendHistory, HISTORY_MAX_PER_CHANNEL, newVaultContents, POR_ARQUIVAR_MAX_POR_CANAL, Vault, type ArmazemDoCofre, type StoredChatMessage, type VaultBackend } from "./vault.js"

/**
 * A media store that fails to open once must not leave the whole session with
 * no store (A-128): the vault tries again, and what waits for an archive page
 * has a bound per channel while the store stays closed.
 */

class MemoryBackend implements VaultBackend {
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

function armazemQueFalha(falhas: number): ArmazemDoCofre & { tentativas: number; aberto: boolean } {
  return {
    tentativas: 0,
    aberto: false,
    async abrir() {
      this.tentativas += 1
      if (this.tentativas <= falhas) throw new Error("local storage failed")
      this.aberto = true
    },
    trancar() {
      this.aberto = false
    },
    async destruir() {},
  }
}

describe("the media store that fails to open (A-128)", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("a failed open is tried again, and armazemPronto waits for it", async () => {
    const vault = new Vault(new MemoryBackend())
    await vault.create("uma frase")
    const armazem = armazemQueFalha(1)
    vault.ligarArmazem(armazem)
    await vault.armazemPronto()
    expect(armazem.tentativas).toBe(2)
    expect(armazem.aberto).toBe(true)
  })

  it("a store that never opens stops trying and armazemPronto still resolves", async () => {
    const vault = new Vault(new MemoryBackend())
    await vault.create("uma frase")
    const armazem = armazemQueFalha(Number.POSITIVE_INFINITY)
    vi.useFakeTimers()
    vault.ligarArmazem(armazem)
    const pronto = vault.armazemPronto()
    await vi.runAllTimersAsync()
    await pronto
    expect(armazem.tentativas).toBe(1 + Vault.ESPERAS_DO_ARMAZEM_MS.length)
    expect(armazem.aberto).toBe(false)
  })

  it("a lock between tries stops them: the store does not open under a locked vault", async () => {
    const vault = new Vault(new MemoryBackend())
    await vault.create("uma frase")
    const armazem = armazemQueFalha(1)
    vault.ligarArmazem(armazem)
    const pronto = vault.armazemPronto()
    vault.lock()
    await pronto
    expect(armazem.tentativas).toBe(1)
    expect(armazem.aberto).toBe(false)
  })

  it("what waits for an archive page has a bound per channel", () => {
    const c = newVaultContents()
    const canal = "!sala:s"
    const total = HISTORY_MAX_PER_CHANNEL + POR_ARQUIVAR_MAX_POR_CANAL + 500
    for (let seq = 1; seq <= total; seq++) {
      const entrada: StoredChatMessage = { seq, sender: "@ana:s", at: seq, payload: { t: "message", id: `m${seq}`, body: "olá", sentAt: seq } }
      appendHistory(c, canal, entrada)
    }
    const espera = c.porArquivar?.[canal] ?? []
    expect(espera.length).toBe(POR_ARQUIVAR_MAX_POR_CANAL)
    // The oldest leave first: the newest wait for their page.
    expect(espera.at(-1)?.seq).toBe(total - HISTORY_MAX_PER_CHANNEL)
  })
})
