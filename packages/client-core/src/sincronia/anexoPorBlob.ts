import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { fromBase64, toBase64, type RelatosNoFio } from "@enclave/protocol"

/**
 * P-13 (1.3.43): a requested attachment through the server's blob store.
 *
 * The responder seals the relay it would have stored for the whole channel with a
 * fresh key, and uploads the ciphertext (class "channel": only seated members can
 * read it). The key goes to the requester in an ephemeral signal of the channel,
 * sealed with the channel's signal key, so the server sees neither. The additional
 * data binds the ciphertext to its channel and request: a blob moved to another
 * request does not open.
 */

const codificador = new TextEncoder()

function aad(canal: string, id: string): Uint8Array {
  return codificador.encode(`orwell-anexo-blob-v1\0${canal}\0${id}`)
}

export function selarAnexoParaBlob(trama: RelatosNoFio, canal: string, id: string): { selado: Uint8Array; x: string; n: string } {
  const k = crypto.getRandomValues(new Uint8Array(32))
  const n = crypto.getRandomValues(new Uint8Array(24))
  const selado = xchacha20poly1305(k, n, aad(canal, id)).encrypt(codificador.encode(JSON.stringify(trama)))
  const saida = { selado, x: toBase64(k), n: toBase64(n) }
  k.fill(0)
  return saida
}

/** The relay, or `null` when it does not open or is not one. The caller checks it like any relay. */
export function abrirAnexoDoBlob(selado: Uint8Array, canal: string, ref: { id: string; x: string; n: string }): RelatosNoFio | null {
  try {
    const claro = xchacha20poly1305(fromBase64(ref.x), fromBase64(ref.n), aad(canal, ref.id)).decrypt(selado)
    const lido = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(claro)) as RelatosNoFio
    return typeof lido === "object" && lido !== null && Array.isArray(lido.itens) ? lido : null
  } catch {
    return null
  }
}
