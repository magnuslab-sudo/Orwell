import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { ed25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { z } from "zod"
import { AssinaturaEd25519, ChaveEd25519 } from "./autoria.js"
import { canonicalBytes, fromBase64, toBase64 } from "./canonical.js"
import { verificarEd25519 } from "./ed25519-nativo.js"
import { signWithDevice, verifyDeviceChain, type Identity } from "./identity.js"

/**
 * The invite link that works with nobody online (1.4.9, decision OC5 of the Explore plan).
 *
 * A link is `<origin>/l/<channel>#<linkId>.<secret>`. The secret lives only in the
 * fragment, which a browser never sends. From it come two keys: one seals the
 * channel's card (an MLS `GroupInfo` with the tree), the other signs the joiner's
 * proof. The server stores the sealed card and the signed token, and can do nothing
 * with them alone: it cannot open the card, and it cannot sign a proof.
 *
 * Everything here is pure: no network, no state. The receiver's checks that need
 * state (the token's device is a leaf; the signer may invite) live with that state.
 */

export const DOMINIO_DA_LIGACAO = "orwell:invite-link:v1"

/**
 * "orwell-ligacao-de-convite-v1", declared in the leaf's capabilities only (never in
 * the group context): "this client checks invite-link joins". A community creates links
 * and refreshes cards only while every leaf of its founder and admins declares it.
 */
export const EXTENSAO_LIGACAO_DE_CONVITE = 0xf0f5

/** A link lives at most 30 days. */
export const LIGACAO_VALIDADE_MAX_MS = 30 * 86_400_000
/** Clock slack between devices when judging expiry. */
export const LIGACAO_FOLGA_MS = 5 * 60_000
/** A sealed card is a GroupInfo with the whole tree: bounded like the common room's card (8 MiB of base64). */
export const CARTAO_SELADO_MAX_BYTES = 6 * 1024 * 1024
/** The capability a server announces in `hello.ok` when it keeps invite-link cards. */
export const CAPACIDADE_LIGACOES_DE_CONVITE = "invite-link"
/** Live links per community on the server. */
export const LIGACOES_POR_CANAL_MAX = 20

const SEGREDO_BYTES = 32
const NONCE_BYTES = 24
const B64 = /^[A-Za-z0-9_-]+$/
const LinkId = z.string().length(22).regex(B64)
const Timestamp = z.number().int().nonnegative()

const encoder = new TextEncoder()

export const CorpoDoConvite = z.object({
  v: z.literal(1),
  canal: z.string().min(1).max(300),
  linkId: LinkId,
  linkPub: ChaveEd25519,
  /** The address of whoever made the link. Their device signs. */
  por: z.string().min(1).max(300),
  em: Timestamp,
  expira: Timestamp,
  escopo: z.literal("comunidade"),
})
export type CorpoDoConvite = z.infer<typeof CorpoDoConvite>

export const ConviteAssinado = CorpoDoConvite.extend({
  /** The device key that signed, the account key, and the account's certificate of the device. */
  ap: ChaveEd25519,
  ck: ChaveEd25519,
  cert: AssinaturaEd25519,
  as: AssinaturaEd25519,
})
export type ConviteAssinado = z.infer<typeof ConviteAssinado>

/** What the joiner puts in the external commit's authenticated data. */
export const LigacaoNaEntrada = z.object({
  v: z.literal(1),
  convite: ConviteAssinado,
  /** The link key's signature over channel, epoch and the joiner's leaf key. */
  prova: AssinaturaEd25519,
})
export type LigacaoNaEntrada = z.infer<typeof LigacaoNaEntrada>

export interface ChavesDaLigacao {
  linkId: string
  linkPub: Uint8Array
  linkPriv: Uint8Array
  chaveDoCartao: Uint8Array
}

export function novoSegredo(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(SEGREDO_BYTES))
}

function derivar(segredo: Uint8Array, rotulo: string): Uint8Array {
  return hkdf(sha256, segredo, encoder.encode(DOMINIO_DA_LIGACAO), encoder.encode(rotulo), 32)
}

export function linkIdDe(linkPub: Uint8Array): string {
  return toBase64(sha256(linkPub)).slice(0, 22)
}

export function chavesDaLigacao(segredo: Uint8Array): ChavesDaLigacao {
  if (segredo.length !== SEGREDO_BYTES) throw new Error("an invite link secret is 32 bytes")
  const linkPriv = derivar(segredo, "sign")
  const linkPub = ed25519.getPublicKey(linkPriv)
  return { linkId: linkIdDe(linkPub), linkPub, linkPriv, chaveDoCartao: derivar(segredo, "card") }
}

/** The bytes a device signs: the domain, a zero byte, the canonical body. */
function mensagemDoConvite(corpo: CorpoDoConvite): Uint8Array {
  const so = CorpoDoConvite.parse(corpo)
  return juntar(encoder.encode(DOMINIO_DA_LIGACAO), new Uint8Array(1), canonicalBytes(so))
}

function limitesDoCorpo(corpo: CorpoDoConvite): boolean {
  return corpo.expira > corpo.em && corpo.expira - corpo.em <= LIGACAO_VALIDADE_MAX_MS
}

export function assinarConvite(identidade: Identity, corpo: CorpoDoConvite): ConviteAssinado {
  const so = CorpoDoConvite.parse(corpo)
  if (so.por !== identidade.address) throw new Error("an invite link is signed by its maker")
  if (!limitesDoCorpo(so)) throw new Error("an invite link lives from 1 ms to 30 days")
  if (so.linkId !== linkIdDe(fromBase64(so.linkPub))) throw new Error("the link id does not come from the link key")
  return {
    ...so,
    ap: toBase64(identidade.deviceSigningPublicKey),
    ck: toBase64(identidade.signingPublicKey),
    cert: toBase64(identidade.credential.signature),
    as: toBase64(signWithDevice(identidade, mensagemDoConvite(so))),
  }
}

export type RazaoDoConvite = "esquema" | "canal" | "limites" | "ligacao" | "cadeia" | "assinatura"

/**
 * Shape, bounds, the link id against its key, the device chain (the account `por`
 * signed device `ap`) and the device's signature. Returns, never throws.
 *
 * Not checked here, because it needs state: that `ap` is a leaf of the group now,
 * that `por` may invite, that the link was not revoked.
 */
export async function verificarConvite(
  bruto: unknown,
  opcoes: { canal?: string } = {},
): Promise<{ ok: true; convite: ConviteAssinado } | { ok: false; razao: RazaoDoConvite }> {
  const lido = ConviteAssinado.safeParse(bruto)
  if (!lido.success) return { ok: false, razao: "esquema" }
  const convite = lido.data
  if (opcoes.canal !== undefined && convite.canal !== opcoes.canal) return { ok: false, razao: "canal" }
  if (!limitesDoCorpo(convite)) return { ok: false, razao: "limites" }
  if (convite.linkId !== linkIdDe(fromBase64(convite.linkPub))) return { ok: false, razao: "ligacao" }
  const aparelho = fromBase64(convite.ap)
  if (!verifyDeviceChain({ address: convite.por, accountKey: fromBase64(convite.ck), deviceKey: aparelho, signature: fromBase64(convite.cert) })) {
    return { ok: false, razao: "cadeia" }
  }
  const { ap: _ap, ck: _ck, cert: _cert, as, ...corpo } = convite
  const boa = await verificarEd25519(fromBase64(as), mensagemDoConvite(corpo), aparelho)
  return boa ? { ok: true, convite } : { ok: false, razao: "assinatura" }
}

/** `verificarConvite` without the native path: for `receive`, which must stay synchronous in its checks. */
export function verificarConviteSincrono(bruto: unknown, opcoes: { canal?: string } = {}): ConviteAssinado | null {
  const lido = ConviteAssinado.safeParse(bruto)
  if (!lido.success) return null
  const convite = lido.data
  if (opcoes.canal !== undefined && convite.canal !== opcoes.canal) return null
  if (!limitesDoCorpo(convite)) return null
  try {
    if (convite.linkId !== linkIdDe(fromBase64(convite.linkPub))) return null
    const aparelho = fromBase64(convite.ap)
    if (!verifyDeviceChain({ address: convite.por, accountKey: fromBase64(convite.ck), deviceKey: aparelho, signature: fromBase64(convite.cert) })) return null
    const { ap: _ap, ck: _ck, cert: _cert, as, ...corpo } = convite
    return ed25519.verify(fromBase64(as), mensagemDoConvite(corpo), aparelho) ? convite : null
  } catch {
    return null
  }
}

export type EstadoDoConvite = "valido" | "expirado" | "revogado" | "futuro"

/** Receiver-side state of a token, with this device's clock and revoked set. */
export function estadoDoConvite(
  convite: Pick<CorpoDoConvite, "linkId" | "em" | "expira">,
  contexto: { agora: number; revogados: ReadonlySet<string>; folgaMs?: number },
): EstadoDoConvite {
  const folga = contexto.folgaMs ?? 0
  if (contexto.revogados.has(convite.linkId)) return "revogado"
  if (contexto.agora + folga < convite.em - LIGACAO_FOLGA_MS) return "futuro"
  if (contexto.agora - folga > convite.expira) return "expirado"
  return "valido"
}

// ------------------------------------------------------------------- card

interface LugarDoCartao {
  canal: string
  linkId: string
  epoch: bigint
}

function dadosAssociados(lugar: LugarDoCartao): Uint8Array {
  return encoder.encode(`${DOMINIO_DA_LIGACAO}\u0000card\u0000${lugar.canal}\u0000${lugar.linkId}\u0000${lugar.epoch.toString()}`)
}

/** Seal a card under the link's secret, bound to channel, link and epoch. Output: nonce then ciphertext. */
export function selarCartao(segredo: Uint8Array, lugar: LugarDoCartao, cartao: Uint8Array): Uint8Array {
  const { chaveDoCartao } = chavesDaLigacao(segredo)
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  return juntar(nonce, xchacha20poly1305(chaveDoCartao, nonce, dadosAssociados(lugar)).encrypt(cartao))
}

/** Open a sealed card. `null` for a card of another link, channel or epoch, or changed bytes. */
export function abrirCartao(segredo: Uint8Array, lugar: LugarDoCartao, selado: Uint8Array): Uint8Array | null {
  if (selado.length <= NONCE_BYTES || selado.length > CARTAO_SELADO_MAX_BYTES) return null
  try {
    const { chaveDoCartao } = chavesDaLigacao(segredo)
    return xchacha20poly1305(chaveDoCartao, selado.subarray(0, NONCE_BYTES), dadosAssociados(lugar)).decrypt(selado.subarray(NONCE_BYTES))
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ proof

interface LugarDaProva {
  canal: string
  epoch: bigint
  /** The joiner's leaf signature key. */
  folha: Uint8Array
}

function mensagemDaProva(lugar: LugarDaProva): Uint8Array {
  return juntar(encoder.encode(`${DOMINIO_DA_LIGACAO}\u0000join\u0000${lugar.canal}\u0000${lugar.epoch.toString()}\u0000`), lugar.folha)
}

export function assinarProva(segredo: Uint8Array, lugar: LugarDaProva): Uint8Array {
  return ed25519.sign(mensagemDaProva(lugar), chavesDaLigacao(segredo).linkPriv)
}

export function verificarProva(linkPub: Uint8Array, lugar: LugarDaProva, prova: Uint8Array): boolean {
  try {
    return ed25519.verify(prova, mensagemDaProva(lugar), linkPub)
  } catch {
    return false
  }
}

export function codificarEntrada(entrada: LigacaoNaEntrada): Uint8Array {
  return canonicalBytes(LigacaoNaEntrada.parse(entrada))
}

/** The authenticated data of an external commit, read as a link join. `null` when it is not one. */
export function lerEntrada(bytes: Uint8Array): LigacaoNaEntrada | null {
  if (bytes.length === 0 || bytes.length > 8 * 1024) return null
  try {
    const lido = LigacaoNaEntrada.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
    return lido.success ? lido.data : null
  } catch {
    return null
  }
}

// -------------------------------------------------------------------- URL

export function formatarLigacao(origem: string, canal: string, linkId: string, segredo: Uint8Array): string {
  return `${origem.replace(/\/+$/, "")}/l/${encodeURIComponent(canal)}#${linkId}.${toBase64(segredo)}`
}

/** Read a link. `null` when it is malformed or its secret does not give its id. */
export function lerLigacao(url: string): { canal: string; linkId: string; segredo: Uint8Array } | null {
  let lido: URL
  try {
    lido = new URL(url)
  } catch {
    return null
  }
  // Any prefix (the web app lives at `/app/`): the link is `.../l/<channel>#<id>.<secret>`.
  const caminho = /\/l\/([^/]+)$/.exec(lido.pathname)
  const fragmento = /^#([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(lido.hash)
  if (!caminho || !fragmento) return null
  try {
    const canal = decodeURIComponent(caminho[1]!)
    const segredo = fromBase64(fragmento[2]!)
    if (segredo.length !== SEGREDO_BYTES || chavesDaLigacao(segredo).linkId !== fragmento[1]) return null
    return { canal, linkId: fragmento[1]!, segredo }
  } catch {
    return null
  }
}

function juntar(...partes: Uint8Array[]): Uint8Array {
  const saida = new Uint8Array(partes.reduce((soma, parte) => soma + parte.length, 0))
  let em = 0
  for (const parte of partes) {
    saida.set(parte, em)
    em += parte.length
  }
  return saida
}
