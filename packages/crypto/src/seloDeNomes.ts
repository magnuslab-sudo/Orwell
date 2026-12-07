import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { x25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"

/**
 * The seal on the names relayed in the public common room (1.4.5, option A).
 *
 * The public room is in clear to the server, and a profile never goes there.
 * A newcomer asks for the names of some members with a ONE-TIME X25519 key; a
 * member online (the owner of a name, or one the server elects) answers with
 * the names it holds, sealed to that key. The server relays the bytes and
 * cannot open them: it never holds the private half, which lives in the
 * asker's memory for one request and is then dropped.
 *
 * - key = HKDF-SHA256(x25519(e, pedido), empty salt, info "orwell-nomes-v1\0" || e || pedido, 32)
 * - XChaCha20-Poly1305, 24-byte random nonce, AAD "orwell-nomes-v1\0" || canal
 * - on the wire: e (32) | nonce (24) | ciphertext
 *
 * `e` is a fresh key per answer, so two answers to one request never share a key.
 */

const ROTULO = "orwell-nomes-v1\0"
const BYTES_DA_CHAVE = 32
const BYTES_DO_NONCE = 24

export interface ParDoPedidoDeNomes {
  publica: Uint8Array
  privada: Uint8Array
}

/** A one-time pair for one request. Memory only. */
export function novoParDoPedidoDeNomes(): ParDoPedidoDeNomes {
  const privada = x25519.utils.randomSecretKey()
  return { privada, publica: x25519.getPublicKey(privada) }
}

function chave(partilhado: Uint8Array, efemera: Uint8Array, pedido: Uint8Array): Uint8Array {
  // A secret of zeros would be the same for any pair (a low-order key): refused, as in `selo.ts`.
  if (partilhado.every((byte) => byte === 0)) throw new Error("degenerate shared secret")
  const rotulo = new TextEncoder().encode(ROTULO)
  const info = new Uint8Array(rotulo.length + efemera.length + pedido.length)
  info.set(rotulo, 0)
  info.set(efemera, rotulo.length)
  info.set(pedido, rotulo.length + efemera.length)
  return hkdf(sha256, partilhado, new Uint8Array(0), info, BYTES_DA_CHAVE)
}

const aad = (canal: string): Uint8Array => new TextEncoder().encode(ROTULO + canal)

/**
 * Seal `texto` to the asker's one-time key, for this room.
 *
 * @throws when the key is not 32 bytes or is of low order.
 */
export function selarNomes(chaveDoPedido: Uint8Array, canal: string, texto: Uint8Array): Uint8Array {
  if (chaveDoPedido.length !== BYTES_DA_CHAVE) throw new Error("the request key is not 32 bytes")
  const privada = x25519.utils.randomSecretKey()
  const e = x25519.getPublicKey(privada)
  const k = chave(x25519.getSharedSecret(privada, chaveDoPedido), e, chaveDoPedido)
  const n = globalThis.crypto.getRandomValues(new Uint8Array(BYTES_DO_NONCE))
  const c = xchacha20poly1305(k, n, aad(canal)).encrypt(texto)
  privada.fill(0)
  k.fill(0)
  const saida = new Uint8Array(e.length + n.length + c.length)
  saida.set(e, 0)
  saida.set(n, e.length)
  saida.set(c, e.length + n.length)
  return saida
}

/** Open an answer with the one-time private key. `null` when it is not for this key or room, or any byte changed. Never throws. */
export function abrirNomes(par: ParDoPedidoDeNomes, canal: string, bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < BYTES_DA_CHAVE + BYTES_DO_NONCE + 16) return null
  try {
    const e = bytes.subarray(0, BYTES_DA_CHAVE)
    const k = chave(x25519.getSharedSecret(par.privada, e), e, par.publica)
    try {
      return xchacha20poly1305(k, bytes.subarray(BYTES_DA_CHAVE, BYTES_DA_CHAVE + BYTES_DO_NONCE), aad(canal)).decrypt(
        bytes.subarray(BYTES_DA_CHAVE + BYTES_DO_NONCE),
      )
    } finally {
      k.fill(0)
    }
  } catch {
    return null
  }
}
