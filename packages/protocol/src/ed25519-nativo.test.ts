import { ed25519 } from "@noble/curves/ed25519.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import { esquecerSuporteEd25519Nativo, verificarEd25519 } from "./ed25519-nativo.js"

const segredo = ed25519.utils.randomSecretKey()
const chave = ed25519.getPublicKey(segredo)
const mensagem = new TextEncoder().encode("an item of the catch-up")
const assinatura = ed25519.sign(mensagem, segredo)

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  esquecerSuporteEd25519Nativo()
})

describe("Ed25519 through WebCrypto, with noble's verdict", () => {
  it("accepts a good signature with WebCrypto", async () => {
    const nativa = vi.spyOn(globalThis.crypto.subtle, "verify")
    expect(await verificarEd25519(assinatura, mensagem, chave)).toBe(true)
    // Once for the platform probe, once for this signature.
    expect(nativa).toHaveBeenCalledTimes(2)
    expect(await nativa.mock.results[1]!.value).toBe(true)
  })

  it("refuses a changed message, a changed signature and a wrong key, like noble", async () => {
    const outra = ed25519.getPublicKey(ed25519.utils.randomSecretKey())
    const mudada = assinatura.slice()
    mudada[10] = (mudada[10] as number) ^ 1
    const casos: [Uint8Array, Uint8Array, Uint8Array][] = [
      [assinatura, new TextEncoder().encode("another item"), chave],
      [mudada, mensagem, chave],
      [assinatura, mensagem, outra],
      [assinatura.subarray(0, 63), mensagem, chave],
      [assinatura, mensagem, new Uint8Array(32)],
    ]
    for (const [a, m, k] of casos) {
      let deNoble = false
      try {
        deNoble = ed25519.verify(a, m, k)
      } catch {
        deNoble = false
      }
      expect(await verificarEd25519(a, m, k)).toBe(deNoble)
    }
  })

  it("without WebCrypto Ed25519 (HeadlessChrome 131), noble answers, as before", async () => {
    vi.spyOn(globalThis.crypto.subtle, "importKey").mockRejectedValue(new DOMException("Algorithm: Unrecognized name", "NotSupportedError"))
    const nativa = vi.spyOn(globalThis.crypto.subtle, "verify")
    expect(await verificarEd25519(assinatura, mensagem, chave)).toBe(true)
    const mudada = assinatura.slice()
    mudada[0] = (mudada[0] as number) ^ 1
    expect(await verificarEd25519(mudada, mensagem, chave)).toBe(false)
    expect(nativa).not.toHaveBeenCalled()
  })

  it("without crypto.subtle at all, noble answers", async () => {
    vi.stubGlobal("crypto", {})
    expect(await verificarEd25519(assinatura, mensagem, chave)).toBe(true)
  })
})
