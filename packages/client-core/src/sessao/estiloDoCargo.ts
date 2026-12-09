/*
  How a role looks, beyond its name and palette colour (1.4.11, decision:
  "editing parity with Discord roles"). For every role: the declared ones, the
  built-in `admin`, and the Founder role.

  WHAT IT HOLDS. A custom colour (`#rrggbb`), an icon (one emoji, or a small PNG
  made on the device), "show the members of this role apart from online
  members" (`hoist`) and, for `admin` and the Founder role, "anyone may mention
  this role" (`mentionable`). A declared role keeps saying "mentionable" with
  the `mencionavel` power it already had (12/11/2026): every released client
  reads that power, so old and new clients agree on who a mention reaches.

  WHERE IT TRAVELS. In a SEPARATE `role.define`, never in the role's own record:
    - Its id is `@e:` and a hash of the role id (`idDoEstilo`). No interface id
      starts with `@`, and the hash fits the 32-character id cap for any role id.
    - `removed: true`, `powers: []`: every released client (1.4.5 to 1.4.9) skips
      a removed role (`rolesOf`), never lists it, never offers it, never
      republishes it. It shows its defaults.
    - The colour, the emoji, `hoist` and `mentionable` ride inside `name` (a known
      field, at most 48 characters), so an old core keeps every byte it signs:
      it stores the record as sent, verifies its signature in a Welcome portrait,
      the channel vault or a relay, and its digest agrees with ours.
    - Only the PNG needs a new field (`iconImage`). An old core drops the field,
      so a relayed or portrait copy of a record WITH an image does not verify
      there. It is dropped as one item, never counted as an ignored live event,
      and it was a removed role to that core anyway. The same limit the profile's
      About page took in 1.4.9 (`payload.perfil.sobre.test.ts`).
  Why not new fields on the role's own record: an old core strips them before
  it verifies, so a Welcome portrait would lose the WHOLE role (name, powers,
  rank) on an old joiner, and an old admin who edits the role would write it
  again without them and wipe them for new readers. A separate record has
  neither problem: an old core never writes it, so it never wipes it.

  WHO MAY WRITE IT. Judged by every receiving device (`estiloAceite`, from
  `#autoridadeAceita`): the Founder role's by the founder only; `admin`'s by the
  founder and admins; a declared role's by whoever may manage that role
  (`podeGerirCargo`: rank above it). A record whose id matches no role here, or
  whose `name` does not decode, or that is not removed, is ignored. The honest
  core refuses the same before sending; that is a courtesy, the receivers decide.
*/
import { sha256 } from "@noble/hashes/sha2.js"
import { fromBase64, toBase64 } from "@enclave/protocol"
import { CARGO_FUNDADOR } from "./cargoDoFundador.js"

/** The prefix of a style record's id. The `@` keeps it apart from every interface id. */
export const PREFIXO_DO_ESTILO = "@e:"

/** The built-in admin role id (`CARGO_ADMIN` in the protocol), here to avoid a cycle. */
const ADMIN = "admin"

/** The longest emoji, in UTF-16 code units (a family with skin tones fits). */
export const EMOJI_MAXIMO = 16

/** The icon image: a PNG of at most this many pixels a side. */
export const ICONE_LADO_MAXIMO = 64

/** And at most this many bytes, after the metadata is stripped. */
export const ICONE_BYTES_MAXIMO = 16_384

/** The colour is not `#rrggbb`. */
export const ERRO_COR_DO_CARGO = "the role colour must be a hex code of six digits"
/** The image is not a small PNG (or not a PNG at all). */
export const ERRO_ICONE_DO_CARGO = "the role icon must be a small png image"
/** The emoji is not one emoji. */
export const ERRO_EMOJI_DO_CARGO = "the role icon must be one emoji"

export type IconeDoCargo = { emoji: string } | { image: string }

/** How a role looks. `hoist` is true when nothing was said: the member list grouped every role before 1.4.11. */
export interface EstiloDoCargo {
  colourHex?: string
  icon?: IconeDoCargo
  hoist: boolean
  mentionable: boolean
}

/** The style of a role nobody styled. */
export const ESTILO_POR_OMISSAO: EstiloDoCargo = { hoist: true, mentionable: false }

/** The id of `role`'s style record: `@e:` and 22 characters of a hash (132 bits). */
export function idDoEstilo(role: string): string {
  const resumo = sha256(new TextEncoder().encode(`orwell-estilo-do-cargo-v1\0${role}`))
  return `${PREFIXO_DO_ESTILO}${toBase64(resumo).slice(0, 22)}`
}

/** Whether a role id is a style record's. */
export function eIdDeEstilo(role: unknown): boolean {
  return typeof role === "string" && role.startsWith(PREFIXO_DO_ESTILO)
}

/** The role a style record belongs to, among the roles this device knows. Null: none. */
export function alvoDoEstilo(id: string, candidatos: Iterable<string>): string | null {
  for (const role of candidatos) if (idDoEstilo(role) === id) return role
  return null
}

const HEX = /^#[0-9a-f]{6}$/

/** One emoji: one grapheme, made of pictographs, flags, keycaps and their joiners only. */
export function eUmEmoji(texto: string): boolean {
  if (texto.length === 0 || texto.length > EMOJI_MAXIMO || /\s/u.test(texto)) return false
  if (!/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[‍️⃣#*0-9])+$/u.test(texto)) return false
  // A pictograph, a flag, or a keycap ("1️⃣"): digits and `#` alone are text.
  if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(texto)) return false
  const Segmentador = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter
  if (!Segmentador) return true
  return [...new Segmentador(undefined, { granularity: "grapheme" }).segment(texto)].length === 1
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** The chunks a picture needs. Everything else (text, EXIF, time, colour profile) is metadata and goes. */
const PEDACOS_DA_IMAGEM = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"])

/**
 * The PNG with only the chunks a picture needs, or null when it is not a PNG
 * this role icon accepts (not a PNG, wider or taller than `ICONE_LADO_MAXIMO`,
 * or above `ICONE_BYTES_MAXIMO` once stripped).
 */
export function pngSemMetadados(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < PNG.length + 12 || PNG.some((b, i) => bytes[i] !== b)) return null
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const partes: Uint8Array[] = [bytes.subarray(0, PNG.length)]
  let i = PNG.length
  let primeiro = true
  let fim = false
  while (i + 12 <= bytes.length) {
    const tamanho = vista.getUint32(i)
    const tipo = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
    const total = 12 + tamanho
    if (i + total > bytes.length) return null
    if (primeiro) {
      if (tipo !== "IHDR" || tamanho !== 13) return null
      const largura = vista.getUint32(i + 8)
      const altura = vista.getUint32(i + 12)
      if (largura < 1 || altura < 1 || largura > ICONE_LADO_MAXIMO || altura > ICONE_LADO_MAXIMO) return null
      primeiro = false
    }
    if (PEDACOS_DA_IMAGEM.has(tipo)) partes.push(bytes.subarray(i, i + total))
    i += total
    if (tipo === "IEND") {
      fim = true
      break
    }
  }
  if (!fim || !partes.some((parte) => String.fromCharCode(...parte.subarray(4, 8)) === "IDAT")) return null
  const tamanho = partes.reduce((soma, parte) => soma + parte.length, 0)
  if (tamanho > ICONE_BYTES_MAXIMO) return null
  const limpa = new Uint8Array(tamanho)
  let em = 0
  for (const parte of partes) {
    limpa.set(parte, em)
    em += parte.length
  }
  return limpa
}

/** Whether a received image is a clean, small PNG: what the honest core sends. Anything else shows no icon. */
export function iconeLimpo(base64: unknown): base64 is string {
  if (typeof base64 !== "string" || base64.length === 0) return false
  let bytes: Uint8Array
  try {
    bytes = fromBase64(base64)
  } catch {
    return false
  }
  const limpa = pngSemMetadados(bytes)
  return limpa !== null && limpa.length === bytes.length
}

/** The style as the honest core sends it: checked, normalised, the image stripped. Throws with the error of the field. */
export function estiloParaEnviar(estilo: Partial<EstiloDoCargo>): EstiloDoCargo {
  const saida: EstiloDoCargo = { hoist: estilo.hoist !== false, mentionable: estilo.mentionable === true }
  if (estilo.colourHex !== undefined && estilo.colourHex !== "") {
    const cor = estilo.colourHex.trim().toLowerCase()
    if (!HEX.test(cor)) throw new Error(ERRO_COR_DO_CARGO)
    saida.colourHex = cor
  }
  const icone = estilo.icon
  if (icone && "emoji" in icone) {
    if (!eUmEmoji(icone.emoji)) throw new Error(ERRO_EMOJI_DO_CARGO)
    saida.icon = { emoji: icone.emoji }
  } else if (icone && "image" in icone) {
    let bytes: Uint8Array | null = null
    try {
      bytes = pngSemMetadados(fromBase64(icone.image))
    } catch {
      bytes = null
    }
    if (!bytes) throw new Error(ERRO_ICONE_DO_CARGO)
    saida.icon = { image: toBase64(bytes) }
  }
  return saida
}

/** The `name` of a style record: `v1`, then `h0` (not apart), `m1` (mentionable), the colour and `e:` with the emoji. */
function nomeDoEstilo(estilo: EstiloDoCargo): string {
  const partes = ["v1"]
  if (!estilo.hoist) partes.push("h0")
  if (estilo.mentionable) partes.push("m1")
  if (estilo.colourHex) partes.push(estilo.colourHex)
  if (estilo.icon && "emoji" in estilo.icon) partes.push(`e:${estilo.icon.emoji}`)
  return partes.join(" ")
}

/** The style a record's `name` says, or null when it does not decode (a forger's text, a future version). */
function estiloDoNome(nome: unknown): EstiloDoCargo | null {
  if (typeof nome !== "string") return null
  const [versao, ...partes] = nome.split(" ")
  if (versao !== "v1") return null
  const estilo: EstiloDoCargo = { hoist: true, mentionable: false }
  for (const parte of partes) {
    if (parte === "h0") estilo.hoist = false
    else if (parte === "m1") estilo.mentionable = true
    else if (HEX.test(parte)) estilo.colourHex = parte
    else if (parte.startsWith("e:") && eUmEmoji(parte.slice(2))) estilo.icon = { emoji: parte.slice(2) }
    else return null
  }
  return estilo
}

/** The record that carries `role`'s style. See the header for every field. */
export function registoDoEstilo(role: string, estilo: EstiloDoCargo, definedAt: number) {
  const imagem = estilo.icon && "image" in estilo.icon ? estilo.icon.image : undefined
  return {
    t: "role.define" as const,
    role: idDoEstilo(role),
    name: nomeDoEstilo(estilo),
    powers: [],
    position: 0,
    rank: 0,
    removed: true,
    definedAt,
    ...(imagem ? { iconImage: imagem } : {}),
  }
}

/** The style a stored record gives, or null when it is not a style record that decodes. A dirty image shows no icon. */
export function estiloDoRegisto(payload: unknown): EstiloDoCargo | null {
  const bruto = payload as { t?: unknown; role?: unknown; name?: unknown; removed?: unknown; iconImage?: unknown } | undefined
  if (!bruto || bruto.t !== "role.define" || !eIdDeEstilo(bruto.role) || bruto.removed !== true) return null
  const estilo = estiloDoNome(bruto.name)
  if (!estilo) return null
  if (iconeLimpo(bruto.iconImage)) estilo.icon = { image: bruto.iconImage }
  return estilo
}

/** The roles a style may belong to here: the stored role ids, `admin` and the Founder role. */
export function candidatosAoEstilo(guardados: Readonly<Record<string, unknown>>): string[] {
  return [...new Set([ADMIN, CARGO_FUNDADOR, ...Object.keys(guardados).filter((role) => !eIdDeEstilo(role))])]
}

/** The style of each role that has one, by role id. */
export function estilosDoCanal(guardados: Readonly<Record<string, { payload: unknown } | undefined>>): Record<string, EstiloDoCargo> {
  const estilos: Record<string, EstiloDoCargo> = {}
  const porId = new Map(candidatosAoEstilo(guardados).map((role) => [idDoEstilo(role), role]))
  for (const [id, entrada] of Object.entries(guardados)) {
    const role = eIdDeEstilo(id) ? porId.get(id) : undefined
    const estilo = role !== undefined ? estiloDoRegisto(entrada?.payload) : null
    if (role !== undefined && estilo) estilos[role] = estilo
  }
  return estilos
}

/** What a receiving device needs to judge a style record. */
export interface JuizoDoEstilo {
  /** The founder this device knows, or null. */
  fundador: string | null
  /** The roles this device knows (`candidatosAoEstilo`). */
  candidatos: Iterable<string>
  /** Whether the sender is the founder or holds `admin` (`mandaEm`). */
  mandaEm: boolean
  /** Whether the sender may manage this declared role (`podeGerirCargo`). */
  podeGerir: (role: string) => boolean
}

/**
 * Whether a style record from `sender` counts here (receiver decides). The
 * Founder role's only from the founder; `admin`'s from who commands; a declared
 * role's from who may manage it. A record for no known role, that does not
 * decode, or that is not removed (it would read as a role with powers) never counts.
 */
export function estiloAceite(payload: Readonly<Record<string, unknown>>, sender: string, juizo: JuizoDoEstilo): boolean {
  if (payload["removed"] !== true || estiloDoNome(payload["name"]) === null) return false
  const alvo = alvoDoEstilo(String(payload["role"]), juizo.candidatos)
  if (alvo === null) return false
  if (alvo === CARGO_FUNDADOR) return juizo.fundador !== null && juizo.fundador !== "" && sender === juizo.fundador
  if (juizo.mandaEm) return true
  if (alvo === ADMIN) return false
  return juizo.podeGerir(alvo)
}

/**
 * The style records this device says again on a join (`republishAuthority`),
 * rebuilt field by field with the original date. The Founder role's only from
 * the founder's device: receivers take it from no one else.
 */
export function estilosParaRepublicar(
  guardados: Readonly<Record<string, { payload: unknown; at?: number } | undefined>>,
  souFundador: boolean,
): ReturnType<typeof registoDoEstilo>[] {
  const porId = new Map(candidatosAoEstilo(guardados).map((role) => [idDoEstilo(role), role]))
  const registos: ReturnType<typeof registoDoEstilo>[] = []
  for (const [id, entrada] of Object.entries(guardados)) {
    const role = porId.get(id)
    const estilo = role !== undefined ? estiloDoRegisto(entrada?.payload) : null
    if (role === undefined || !estilo || (role === CARGO_FUNDADOR && !souFundador)) continue
    registos.push(registoDoEstilo(role, estilo, entrada?.at ?? 1))
  }
  return registos
}
