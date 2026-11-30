import { ed25519 } from "@noble/curves/ed25519.js"

/**
 * Ed25519 verification through the browser's WebCrypto when it has it, and
 * noble when it does not (1.3.31).
 *
 * noble verifies with BigInt arithmetic: a phone's catch-up checked hundreds of
 * item signatures and that was about 100 MB of garbage (allocation sampling),
 * which WebKit adds to the page's peak. WebCrypto does the same check in native
 * code (Safari 17+, Chrome 113+, Firefox 129+, Node 20+).
 *
 * **The verdict is always noble's.** noble checks with ZIP-215 (cofactored, the
 * permissive rule), WebCrypto with RFC 8032. Whatever WebCrypto accepts, ZIP-215
 * accepts too, so a native `true` is final. A native `false` is checked again by
 * noble, so a non-canonical signature that noble accepts is never refused here
 * and two devices on different browsers never disagree about an item. Honest
 * signatures are canonical and never take that second path.
 *
 * A browser without WebCrypto Ed25519 (HeadlessChrome 131, old Safari) is found
 * once, with a known key, and from then on goes straight to noble, as before.
 */

let suporte: Promise<boolean> | null = null

/** For tests: forget what was found about the platform. */
export function esquecerSuporteEd25519Nativo(): void {
  suporte = null
  importadas.clear()
}

function temSuporte(): Promise<boolean> {
  suporte ??= (async () => {
    const subtle = globalThis.crypto?.subtle
    if (!subtle) return false
    try {
      const segredo = new Uint8Array(32).fill(7)
      const chave = ed25519.getPublicKey(segredo)
      const mensagem = new Uint8Array([1, 2, 3])
      const assinatura = ed25519.sign(mensagem, segredo)
      const importada = await subtle.importKey("raw", chave as Uint8Array<ArrayBuffer>, { name: "Ed25519" }, false, ["verify"])
      return await subtle.verify({ name: "Ed25519" }, importada, assinatura as Uint8Array<ArrayBuffer>, mensagem)
    } catch {
      return false
    }
  })()
  return suporte
}

/** The few device keys of a catch-up, imported once each. */
const importadas = new Map<string, Promise<CryptoKey>>()
const IMPORTADAS_MAX = 128

function importar(subtle: SubtleCrypto, chave: Uint8Array): Promise<CryptoKey> {
  let nome = ""
  for (const byte of chave) nome += byte.toString(16).padStart(2, "0")
  let feita = importadas.get(nome)
  if (!feita) {
    feita = subtle.importKey("raw", chave.slice() as Uint8Array<ArrayBuffer>, { name: "Ed25519" }, false, ["verify"])
    feita.catch(() => importadas.delete(nome))
    importadas.set(nome, feita)
    if (importadas.size > IMPORTADAS_MAX) importadas.delete(importadas.keys().next().value as string)
  }
  return feita
}

/** Same answer as `ed25519.verify(assinatura, mensagem, chave)` from noble; never throws. */
export async function verificarEd25519(assinatura: Uint8Array, mensagem: Uint8Array, chave: Uint8Array): Promise<boolean> {
  if (assinatura.length === 64 && chave.length === 32 && (await temSuporte())) {
    try {
      const subtle = globalThis.crypto.subtle
      const importada = await importar(subtle, chave)
      if (await subtle.verify({ name: "Ed25519" }, importada, assinatura as Uint8Array<ArrayBuffer>, mensagem as Uint8Array<ArrayBuffer>)) return true
    } catch {
      // A key WebCrypto will not import (not a point): noble decides.
    }
  }
  try {
    return ed25519.verify(assinatura, mensagem, chave)
  } catch {
    return false
  }
}
