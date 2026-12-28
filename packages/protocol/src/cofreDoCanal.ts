import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { hmac } from "@noble/hashes/hmac.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { randomBytes } from "@noble/hashes/utils.js"
import { ItemRelatado } from "./autoria.js"
import { COFRE_BALDE_BYTES, COFRE_ENTRADA_MAX_BYTES } from "./wire.js"
import { fromBase64, toBase64 } from "./canonical.js"

/**
 * The channel state in the server cofre (phase 3b of the encrypted-state plan, P-10).
 *
 * **What it is.** One entry per fact of the channel state (the founding, a role,
 * an assignment, a category, a room, the banner, each member's profile). Each
 * entry is the ORIGINAL payload with its authorship (`ItemRelatado`), the same
 * item a relay or the Welcome portrait carries. A reader trusts nobody: each
 * item goes through `receberItem` and the authority guards, as a portrait does.
 *
 * **Keys.** `K_canal` is 32 random bytes per channel, made by a member and given
 * to the others inside the channel's MLS group (`canal.chave`), so the server
 * never has it. The entry name is an HMAC of the logical name under `K_canal`
 * (22 base64url characters): `sala:geral` never reaches the wire. The contents
 * are XChaCha20-Poly1305 under `K_canal`, padded to `COFRE_BALDE_BYTES`, with
 * the channel address, the entry name and the key id as additional data.
 *
 * **Rotation.** A removal makes a new key in the new epoch (`desde`). A removed
 * member holds the old key only: what it writes under that key carries an old
 * `kid`, and readers drop it.
 *
 * **Old clients.** `canal.chave` is a payload kind a client before 1.3.44 does not
 * know, and unknown kinds count toward deafness. It is sent only in a channel
 * where every leaf declares `EXTENSAO_COFRE_DO_CANAL`.
 */

/**
 * "orwell-cofre-do-canal-v1", in the private use range beside the other
 * Orwell extensions (0xf0f0 portrait, 0xf0f1 permissions, 0xf0f2 profiles on
 * request, 0xf0f3 private rooms). Only DECLARED in a leaf's capabilities: this
 * client reads the channel state from the server cofre when it joins, and knows
 * `canal.chave`.
 */
export const EXTENSAO_COFRE_DO_CANAL = 0xf0f4

/** The key of a channel's cofre, as it is kept in the device vault and as `canal.chave` carries it. */
export interface ChaveDoCanal {
  /** 32 bytes, base64url. */
  k: string
  /** The key id: 12 random bytes, base64url (16 characters). */
  kid: string
  /** The epoch the key was made in. A higher one replaces a lower one. */
  desde: number
}

/** The additional-data label of an entry. Changing it is a new format. */
const ROTULO = "orwell-cofre-v1"
/** The format byte at the start of an entry's contents. */
const FORMATO = 1
const KID_BYTES = 12
const NONCE_BYTES = 24
const CABECALHO_BYTES = 1 + KID_BYTES + NONCE_BYTES
const ETIQUETA_BYTES = 16

/** A new random key for a channel, made in epoch `desde`. */
export function novaChaveDoCanal(desde: number): ChaveDoCanal {
  return { k: toBase64(randomBytes(32)), kid: toBase64(randomBytes(KID_BYTES)), desde }
}

/** Whether `nova` replaces `actual`: the higher epoch, then the smaller id (so two members that made one at once agree). */
export function chaveVence(nova: ChaveDoCanal, actual: ChaveDoCanal | undefined): boolean {
  if (!actual) return true
  if (nova.desde !== actual.desde) return nova.desde > actual.desde
  return nova.kid < actual.kid
}

/** Whether a value is a well-formed `ChaveDoCanal`. */
export function eChaveDoCanal(valor: unknown): valor is ChaveDoCanal {
  if (typeof valor !== "object" || valor === null) return false
  const v = valor as Record<string, unknown>
  if (typeof v["k"] !== "string" || typeof v["kid"] !== "string" || typeof v["desde"] !== "number") return false
  if (!Number.isSafeInteger(v["desde"]) || v["desde"] < 0) return false
  try {
    return fromBase64(v["k"]).length === 32 && fromBase64(v["kid"]).length === KID_BYTES
  } catch {
    return false
  }
}

/**
 * The logical name of the fact an item states, or null for an item the cofre does
 * not hold. One entry per fact: the newest item of a fact replaces the older.
 *
 * A ban and a timeout travel in a `role.assign`, and are facts of their own (1.4.20):
 * `ban:` and `mute:`. An older reader works out another name for them and refuses the
 * entry, as it refuses any entry it cannot place.
 */
export function nomeDoFacto(item: { a: string; p: Record<string, unknown> }): string | null {
  const p = item.p
  switch (p["t"]) {
    case "room.created":
      return "fundacao"
    case "role.define":
      return typeof p["role"] === "string" ? `cargo:${p["role"]}` : null
    case "role.assign":
      return typeof p["subject"] === "string" ? `${p["ban"] !== undefined ? "ban" : p["mute"] !== undefined ? "mute" : "atribuicao"}:${p["subject"]}` : null
    case "channel.category":
      return typeof p["category"] === "string" ? `categoria:${p["category"]}` : null
    case "channel.meta":
      return typeof p["room"] === "string" ? `sala:${p["room"]}` : null
    case "space.meta":
      return "letreiro"
    /*
      Profiles are not held (yet): the cofre keeps the light form only (a portrait
      by its marker), and a reader that applied it lost the portrait it had. They
      keep their own path (the profile request, F10) until A-021 lets a receiver
      keep the stored portrait when the digest matches.
    */
    default:
      return null
  }
}

/**
 * Every fact an item states: its own, and the slow mode of a room, said inside the
 * room and replaced on its own (`slow:`, 1.4.20). A later declaration of the room does
 * not repeat it.
 */
export function factNames(item: { a: string; p: Record<string, unknown> }): string[] {
  const own = nomeDoFacto(item)
  if (own === null) return []
  return item.p["t"] === "channel.meta" && item.p["slow"] !== undefined ? [own, `slow:${item.p["room"] as string}`] : [own]
}

/** The opaque entry name of a logical name: 16 bytes of HMAC-SHA256 under the key, base64url (22 characters). */
export function nomeOpaco(chave: ChaveDoCanal, logico: string): string {
  const mac = hmac(sha256, fromBase64(chave.k), new TextEncoder().encode(`${ROTULO}\u0000nome\u0000${logico}`))
  return toBase64(mac.slice(0, 16))
}

function dadosAdicionais(canal: string, nome: string, kid: Uint8Array): Uint8Array {
  const texto = new TextEncoder().encode(`${ROTULO}\u0000${canal}\u0000${nome}\u0000`)
  const saida = new Uint8Array(texto.length + kid.length)
  saida.set(texto)
  saida.set(kid, texto.length)
  return saida
}

/**
 * The contents of one entry: format byte, key id, nonce, then the item sealed.
 * The plaintext is padded with spaces so the whole measures a multiple of
 * `COFRE_BALDE_BYTES` (JSON reads trailing spaces as nothing). Null when the item
 * does not fit in one entry.
 */
export function selarEntrada(chave: ChaveDoCanal, canal: string, nome: string, item: ItemRelatado): Uint8Array | null {
  const json = new TextEncoder().encode(JSON.stringify(item))
  const minimo = CABECALHO_BYTES + json.length + ETIQUETA_BYTES
  const total = Math.ceil(minimo / COFRE_BALDE_BYTES) * COFRE_BALDE_BYTES
  if (total > COFRE_ENTRADA_MAX_BYTES) return null
  const claro = new Uint8Array(total - CABECALHO_BYTES - ETIQUETA_BYTES).fill(0x20)
  claro.set(json)
  const kid = fromBase64(chave.kid)
  const nonce = randomBytes(NONCE_BYTES)
  const selado = xchacha20poly1305(fromBase64(chave.k), nonce, dadosAdicionais(canal, nome, kid)).encrypt(claro)
  const saida = new Uint8Array(total)
  saida[0] = FORMATO
  saida.set(kid, 1)
  saida.set(nonce, 1 + KID_BYTES)
  saida.set(selado, CABECALHO_BYTES)
  return saida
}

/** The key id an entry was sealed under, or null for contents in no known format. */
export function kidDaEntrada(conteudo: Uint8Array): string | null {
  if (conteudo.length < CABECALHO_BYTES + ETIQUETA_BYTES || conteudo[0] !== FORMATO) return null
  return toBase64(conteudo.slice(1, 1 + KID_BYTES))
}

/**
 * Opens one entry with the channel key. Null for anything that does not open as
 * an item under THIS key: another key id (old, or made by someone removed), a
 * forged or damaged entry, or an entry whose name is not the one it was sealed
 * under (the server swapped two entries).
 */
export function abrirEntrada(chave: ChaveDoCanal, canal: string, nome: string, conteudo: Uint8Array): ItemRelatado | null {
  if (kidDaEntrada(conteudo) !== chave.kid) return null
  const kid = conteudo.slice(1, 1 + KID_BYTES)
  const nonce = conteudo.slice(1 + KID_BYTES, CABECALHO_BYTES)
  try {
    const claro = xchacha20poly1305(fromBase64(chave.k), nonce, dadosAdicionais(canal, nome, kid)).decrypt(conteudo.slice(CABECALHO_BYTES))
    const item = ItemRelatado.safeParse(JSON.parse(new TextDecoder().decode(claro)))
    return item.success ? item.data : null
  } catch {
    return null
  }
}
