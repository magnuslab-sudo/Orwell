import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { base64FromBytes, type VaultContents } from "./vault.js"

/**
 * The vault's unlock off the page thread (A-079, 1.3.41): the ciphertext's
 * base64, the XChaCha20-Poly1305 decryption, the text decode and the JSON
 * parse, all in the seal Worker, with the file bytes moved there.
 *
 * Measured in the audit: about 9 ms per MB in one task on an M4, 4 to 6 times
 * that on a phone, and about 6.6 times the vault's size alive at once, on the
 * page. Half of the phones' "unclean exit" signals were in this phase. The page
 * keeps only the envelope parse (a few hundred bytes) and the key derivation,
 * which already runs in its own Worker; the contents come back as a structured
 * clone, which the group store made small (groups no longer ride inside).
 */

/** Where the ciphertext's base64 sits in the file bytes (`envelopeFromBytes`). */
export interface CofreBruto {
  raw: Uint8Array
  begin: number
  stop: number
}

/** The one message a wrong key gives, the same the page path gives. */
export const ERRO_DA_CHAVE_DO_COFRE = "wrong passphrase, or the vault is damaged"

/** Opens the file bytes to contents. Throws `ERRO_DA_CHAVE_DO_COFRE` on a wrong key or broken ciphertext. */
export function abrirCofre(bruto: CofreBruto, key: Uint8Array, nonce: Uint8Array): Partial<VaultContents> {
  let bytes: Uint8Array
  try {
    bytes = base64FromBytes(bruto.raw, bruto.begin, bruto.stop)
    if (bytes.length < 16) throw new Error("short")
    bytes = xchacha20poly1305(key, nonce).decrypt(bytes, bytes.subarray(0, bytes.length - 16))
  } catch {
    throw new Error(ERRO_DA_CHAVE_DO_COFRE)
  }
  const texto = new TextDecoder().decode(bytes)
  bytes.fill(0)
  return JSON.parse(texto) as Partial<VaultContents>
}

/** What the vault calls to open off its thread. See `Vault.abridor`. */
export type AbridorDoCofre = (bruto: CofreBruto, key: Uint8Array, nonce: Uint8Array) => Promise<Partial<VaultContents>>
