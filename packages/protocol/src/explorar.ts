import { z } from "zod"
import { AssinaturaEd25519, ChaveEd25519, verificarAutoria } from "./autoria.js"
import { canonicalBytes, fromBase64, toBase64 } from "./canonical.js"
import { verificarEd25519 } from "./ed25519-nativo.js"
import { signWithDevice, verifyDeviceChain, type Identity } from "./identity.js"
import { ConviteAssinado, chavesDaLigacao, verificarConviteSincrono } from "./ligacaoDeConvite.js"
import { CARGO_ADMIN } from "./permissoes.js"

/**
 * Explore (1.4.9): the public directory of communities. A listing is opt-in, made by a
 * founder or an administrator, and signed by their device. Joining is the invite link that
 * works with nobody online (`ligacaoDeConvite.ts`): the listing carries a whole link, secret
 * included, on purpose.
 *
 * Pure: no network, no state. The server checks the same things plus what needs its state
 * (the founder it knows, the seat, the device manifest, the cap of 4).
 */

export const CAPACIDADE_EXPLORAR = "explore"
export const DOMINIO_DO_EXPLORAR = "orwell:explore:v1"
export const ROTAS_DO_EXPLORAR = {
  indice: "/_enclave/explorar/indice",
  icone: "/_enclave/explorar/icone",
  publicar: "/_enclave/explorar/publicar",
  retirar: "/_enclave/explorar/retirar",
  estado: "/_enclave/explorar/estado",
  contestar: "/_enclave/explorar/contestar",
} as const

export const EXPLORAR_NOME_MAX = 100
export const EXPLORAR_DESCRICAO_MAX = 300
export const EXPLORAR_ICONE_MAX_BYTES = 64 * 1024
/** Decision O4 of the Explore plan: at most 4 listings per account at the same time. */
export const EXPLORAR_POR_CONTA = 4
export const EXPLORAR_POR_PAGINA = 100
export const EXPLORAR_MAXIMO = 2_000
export const EXPLORAR_PROVA_MAX_ELOS = 3
export const EXPLORAR_CONTESTADO_DIAS = 7

const B64 = /^[A-Za-z0-9_-]+$/
const Resumo256 = z.string().length(43).regex(B64)

export const CorpoDoAnuncio = z.object({
  v: z.literal(1),
  canal: z.string().min(1).max(300),
  nome: z.string().min(1).max(EXPLORAR_NOME_MAX),
  descricao: z.string().max(EXPLORAR_DESCRICAO_MAX),
  icone: z.object({ sha: Resumo256, tipo: z.enum(["image/webp", "image/png", "image/jpeg"]) }).optional(),
  /** A whole invite link: its secret and its signed token. Public on purpose: "Join" is this link. */
  convite: z.object({ segredo: z.string().length(43).regex(B64), token: ConviteAssinado }),
  /** The signer's address. */
  autor: z.string().min(1).max(300),
  /** Newest wins; the server refuses an older one. */
  em: z.number().int().nonnegative(),
})
export type CorpoDoAnuncio = z.infer<typeof CorpoDoAnuncio>

export const AnuncioAssinado = z.object({
  /** The canonical JSON of the body: the exact bytes that were signed. */
  corpo: z.string().max(16 * 1024),
  aparelho: ChaveEd25519,
  ck: ChaveEd25519,
  cert: AssinaturaEd25519,
  as: AssinaturaEd25519,
})
export type AnuncioAssinado = z.infer<typeof AnuncioAssinado>

/** One link of the role proof: a stored, signed `role.assign`, who wrote it, and that writer's device chain. */
export const EloDeCargo = z.object({
  por: z.string().min(1).max(300),
  ck: ChaveEd25519,
  cert: AssinaturaEd25519,
  payload: z.record(z.string(), z.unknown()),
})
export type EloDeCargo = z.infer<typeof EloDeCargo>
export const ElosDeCargo = z.array(EloDeCargo).max(EXPLORAR_PROVA_MAX_ELOS)

export const PedidoDePublicar = z.object({ anuncio: AnuncioAssinado, prova: ElosDeCargo, icone: z.string().max(90_000).optional() })
export type PedidoDePublicar = z.infer<typeof PedidoDePublicar>

export const AnuncioNoIndice = z.object({
  anuncio: AnuncioAssinado,
  prova: ElosDeCargo,
  /** The server's count, approximate and unsigned: shown as "About N members". */
  membros: z.number().int().nonnegative(),
  novos7d: z.number().int().nonnegative(),
  publicadoEm: z.number().int(),
  /** Who the listing stands on, with `prova` below them. From the 1.4.20 server: the signer, and no proof (R1-52). */
  fundador: z.string().max(300),
})
export type AnuncioNoIndice = z.infer<typeof AnuncioNoIndice>

/** Stable codes of the server's refusals. A code never changes meaning and is never reused. */
export const CODIGOS_DE_RECUSA_DO_EXPLORAR = [
  "explorar-off",
  "explorar-assinatura",
  "explorar-canal",
  "explorar-sem-lugar",
  "explorar-sem-poder",
  "explorar-limite",
  "explorar-escondido",
  "explorar-antigo",
  "explorar-grande",
  "explorar-cheio",
  "explorar-ritmo",
] as const
export type CodigoDeRecusaDoExplorar = (typeof CODIGOS_DE_RECUSA_DO_EXPLORAR)[number]

const encoder = new TextEncoder()

function mensagemDoAnuncio(corpo: string): Uint8Array {
  const dominio = encoder.encode(DOMINIO_DO_EXPLORAR)
  const bytes = encoder.encode(corpo)
  const saida = new Uint8Array(dominio.length + 1 + bytes.length)
  saida.set(dominio, 0)
  saida.set(bytes, dominio.length + 1)
  return saida
}

/** The link in the body opens the token's link, for the same channel. */
function conviteCoerente(corpo: CorpoDoAnuncio): boolean {
  const token = verificarConviteSincrono(corpo.convite.token, { canal: corpo.canal })
  if (!token) return false
  try {
    return chavesDaLigacao(fromBase64(corpo.convite.segredo)).linkId === token.linkId
  } catch {
    return false
  }
}

export function assinarAnuncio(identidade: Identity, corpo: CorpoDoAnuncio): AnuncioAssinado {
  const so = CorpoDoAnuncio.parse(corpo)
  if (so.autor !== identidade.address) throw new Error("a listing is signed by its author")
  if (!conviteCoerente(so)) throw new Error("the listing's invite link is not for this community")
  const texto = new TextDecoder().decode(canonicalBytes(so))
  return {
    corpo: texto,
    aparelho: toBase64(identidade.deviceSigningPublicKey),
    ck: toBase64(identidade.signingPublicKey),
    cert: toBase64(identidade.credential.signature),
    as: toBase64(signWithDevice(identidade, mensagemDoAnuncio(texto))),
  }
}

/** The body of a listing, parsed, without checking anything. */
export function corpoDoAnuncio(anuncio: AnuncioAssinado): CorpoDoAnuncio | null {
  try {
    const lido = CorpoDoAnuncio.safeParse(JSON.parse(anuncio.corpo))
    return lido.success ? lido.data : null
  } catch {
    return null
  }
}

export type RazaoDoAnuncio = "esquema" | "canonico" | "cadeia" | "assinatura" | "convite"

/** Shape, canonical bytes, device chain of the author, signature, the link. Returns, never throws. */
export async function verificarAnuncio(bruto: unknown): Promise<{ ok: true; corpo: CorpoDoAnuncio; anuncio: AnuncioAssinado } | { ok: false; razao: RazaoDoAnuncio }> {
  const lido = AnuncioAssinado.safeParse(bruto)
  if (!lido.success) return { ok: false, razao: "esquema" }
  const anuncio = lido.data
  const corpo = corpoDoAnuncio(anuncio)
  if (!corpo) return { ok: false, razao: "esquema" }
  if (new TextDecoder().decode(canonicalBytes(corpo)) !== anuncio.corpo) return { ok: false, razao: "canonico" }
  try {
    if (!verifyDeviceChain({ address: corpo.autor, accountKey: fromBase64(anuncio.ck), deviceKey: fromBase64(anuncio.aparelho), signature: fromBase64(anuncio.cert) })) {
      return { ok: false, razao: "cadeia" }
    }
    if (!(await verificarEd25519(fromBase64(anuncio.as), mensagemDoAnuncio(anuncio.corpo), fromBase64(anuncio.aparelho)))) return { ok: false, razao: "assinatura" }
  } catch {
    return { ok: false, razao: "assinatura" }
  }
  if (!conviteCoerente(corpo)) return { ok: false, razao: "convite" }
  return { ok: true, corpo, anuncio }
}

/** A link stands on its own: signed by `por`'s device, that device certified by `por`'s account, a real role change. */
function eloValido(canal: string, elo: EloDeCargo): { sujeito: string; roles: string[]; em: number } | null {
  const p = elo.payload
  if (p["t"] !== "role.assign" || typeof p["subject"] !== "string" || !Array.isArray(p["roles"])) return null
  if (typeof p["assignedAt"] !== "number" || p["assignedAt"] <= 0 || p["ban"] !== undefined) return null
  const veredicto = verificarAutoria(canal, elo.por, p)
  if (!veredicto.ok) return null
  try {
    if (!verifyDeviceChain({ address: elo.por, accountKey: fromBase64(elo.ck), deviceKey: fromBase64(veredicto.aparelho), signature: fromBase64(elo.cert) })) return null
  } catch {
    return null
  }
  return { sujeito: p["subject"], roles: (p["roles"] as unknown[]).filter((r): r is string => typeof r === "string"), em: p["assignedAt"] }
}

/**
 * The founder needs no proof. Anyone else: a chain of signed `role.assign`, link 1 written by
 * the founder, each next one by the subject of the one before, every subject given `admin`
 * (the built-in role, not a custom one with a similar name), the last subject the author.
 */
export function verificarProvaDeCargo(canal: string, fundador: string, autor: string, prova: readonly EloDeCargo[]): boolean {
  if (autor === fundador) return prova.length === 0
  if (prova.length === 0 || prova.length > EXPLORAR_PROVA_MAX_ELOS) return false
  let quemManda = fundador
  for (const elo of prova) {
    if (elo.por !== quemManda) return false
    const lido = eloValido(canal, elo)
    if (!lido || !lido.roles.includes(CARGO_ADMIN)) return false
    quemManda = lido.sujeito
  }
  return quemManda === autor
}

/**
 * A contest beats a proof when it is a valid `role.assign`, newer than the link that made its
 * subject admin, without `admin`, for a subject of the chain, written by the founder or by a
 * subject higher in the chain.
 */
export function provaMaisRecente(canal: string, fundador: string, prova: readonly EloDeCargo[], contestacao: EloDeCargo): boolean {
  const lido = eloValido(canal, contestacao)
  if (!lido || lido.roles.includes(CARGO_ADMIN)) return false
  const autoridade = new Set([fundador])
  for (const elo of prova) {
    const doElo = eloValido(canal, elo)
    if (!doElo) return false
    if (doElo.sujeito === lido.sujeito) return autoridade.has(contestacao.por) && lido.em > doElo.em
    autoridade.add(doElo.sujeito)
  }
  return false
}

// ------------------------------------------------------------ sort and search

export interface Ordenavel {
  nome: string
  descricao: string
  membros: number
  novos7d: number
  publicadoEm: number
}

export type OrdemDoExplorar = "tendencias" | "novas" | "membros"

/** Trending is the net growth of the member count in the last 7 days (plan D9). */
export function pontuacaoDeTendencia(a: Pick<Ordenavel, "novos7d">): number {
  return a.novos7d
}

export function ordenarAnuncios<T extends Ordenavel>(lista: readonly T[], ordem: OrdemDoExplorar): T[] {
  const porNome = (a: T, b: T) => a.nome.localeCompare(b.nome)
  const copia = [...lista]
  if (ordem === "novas") return copia.sort((a, b) => b.publicadoEm - a.publicadoEm || porNome(a, b))
  if (ordem === "membros") return copia.sort((a, b) => b.membros - a.membros || porNome(a, b))
  return copia.sort((a, b) => pontuacaoDeTendencia(b) - pontuacaoDeTendencia(a) || b.membros - a.membros || porNome(a, b))
}

function dobrar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
}

/** Case and accents folded; name matches first, then description; an empty query returns all, in order. */
export function procurarAnuncios<T extends Ordenavel>(lista: readonly T[], texto: string): T[] {
  const q = dobrar(texto)
  if (!q) return [...lista]
  const noNome = lista.filter((a) => dobrar(a.nome).includes(q))
  const naDescricao = lista.filter((a) => !noNome.includes(a) && dobrar(a.descricao).includes(q))
  return [...noNome, ...naDescricao]
}

/** The SHA-256 of a listing's exact text, base64url: what a report names. */
export function resumoDoAnuncio(anuncio: AnuncioAssinado, sha256: (bytes: Uint8Array) => Uint8Array): string {
  return toBase64(sha256(encoder.encode(anuncio.corpo)))
}
