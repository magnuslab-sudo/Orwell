import { credentialAtLeaf, leavesOf, type GroupSession } from "@enclave/crypto"
import {
  AnuncioNoIndice,
  CAPACIDADE_EXPLORAR,
  CARGO_ADMIN,
  EXPLORAR_DESCRICAO_MAX,
  EXPLORAR_ICONE_MAX_BYTES,
  EXPLORAR_POR_CONTA,
  ROTAS_DO_EXPLORAR,
  ROTAS_DA_DENUNCIA,
  assinarAnuncio,
  formatarLigacao,
  fromBase64,
  toBase64,
  verificarAnuncio,
  verificarProvaDeCargo,
  type AnuncioAssinado,
  type CorpoDoAnuncio,
  type EloDeCargo,
  type Identity,
  type RotaAssinadaDoExplorar,
  type UserAddress,
} from "@enclave/protocol"
import { assinarPedido, enviarPedidoAssinado } from "../denuncia.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { origemDoServidorDe } from "../relato.js"
import type { Vault } from "../vault.js"
import type { InviteLinks } from "./inviteLinks.js"

/**
 * Explore in the core (1.4.9, slice 5): read the directory, publish and withdraw a listing,
 * and join from one. Joining is the invite link (`inviteLinks.ts`): nobody needs to be online.
 *
 * Every listing read from the server is verified on this device (signature, author's chain,
 * the role proof against the founder the server names, the link inside it); a listing that
 * fails is dropped and counted, never shown.
 */

export interface PortaDoExplorar {
  identity(): Identity
  vault(): Vault
  serverCapabilities(): string[]
  grupoDe(canal: string): GroupSession | undefined
  fundador(canal: string): string | undefined
  cargosDe(canal: string, address: string): string[]
  nomeDoEspaco(canal: string): string | undefined
  ligacoes(): InviteLinks
  eComunidade(canal: string): boolean
  /** The channels of this account. */
  canais(): string[]
  /** The common room this server announced in `hello.ok` (1.4.13: the official entry must be it). Absent: none. */
  salaComum?(): string | null
  /** A timer that does not keep the process alive. */
  agendar(fn: () => void, ms: number): void
  buscar: typeof fetch
}

/** How long after a role write the listing is checked, plus up to `ESPERA_JITTER_MS` (several members see it at once). */
export const ESPERA_DA_AUTORIDADE_MS = 2_000
export const ESPERA_JITTER_MS = 3_000
/** After a signer leaves, how much longer a device that does not manage the community waits (1.4.11). */
export const ESPERA_DOS_ADMINS_MS = 5_000
/** The signer's devices renew the listing's link when it has less than this left; any other administrator in the last `RENOVAR_OUTROS_MS`. */
export const RENOVAR_SIGNATARIO_MS = 5 * 86_400_000
export const RENOVAR_OUTROS_MS = 2 * 86_400_000
/** How often an online device looks at the listings it may renew. */
export const RENOVAR_CADA_MS = 12 * 3_600_000
/** The server reads at most this many communities in one `estado` request. */
export const ESTADOS_POR_PEDIDO = 50

/** The server's public community in Explore (1.4.13): its address and member count; since 1.4.14 its icon. */
export interface OficialNoExplorar {
  canal: string
  membros: number
  /** The icon its members see, a raster data URL (1.4.14). Absent: none published, or an older server. */
  icone?: string
}

/** What the card may draw: a raster data URL, never SVG, bounded by the public event size. */
const ICONE_DO_OFICIAL = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/
const ICONE_DO_OFICIAL_MAX = 128 * 1024

/** The image types a listing's icon may have: the three the server reads from the first bytes. */
export type ListingIconType = "image/png" | "image/jpeg" | "image/webp"

/** An icon ready for a listing: its bytes, the type read from them, and the SHA-256 the listing signs. */
export interface ListingIcon {
  bytes: Uint8Array
  tipo: ListingIconType
  sha: string
}

/** The image type by its first bytes, as the server reads it (`tipoPelosBytes` there). */
function typeFromBytes(bytes: Uint8Array): ListingIconType | undefined {
  const b = (i: number): number => bytes[i] ?? -1
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png"
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg"
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "image/webp"
  return undefined
}

const ICON_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/

/**
 * A data URL as a listing icon (1.4.18), or nothing when the server would refuse it: only a
 * PNG, JPEG or WebP by its bytes, at most `EXPLORAR_ICONE_MAX_BYTES`. Never SVG, never a GIF.
 */
export function iconFromDataUrl(dataUrl: string): ListingIcon | undefined {
  // The length first: a large string is not matched nor decoded.
  if (dataUrl.length > EXPLORAR_ICONE_MAX_BYTES * 2) return undefined
  const base64 = ICON_DATA_URL.exec(dataUrl)?.[1]
  if (!base64) return undefined
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  } catch {
    return undefined
  }
  const tipo = typeFromBytes(bytes)
  if (!tipo || bytes.length === 0 || bytes.length > EXPLORAR_ICONE_MAX_BYTES) return undefined
  return { bytes, tipo, sha: toBase64(sha256(bytes)) }
}

function dataUrlOf(tipo: string, bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${tipo};base64,${btoa(binary)}`
}

/** How many listing icons are read from the server at the same time, and how many are kept in memory. */
const ICONS_AT_A_TIME = 8
const ICONS_KEPT_MAX = 400

export interface ListingRead {
  canal: string
  nome: string
  descricao: string
  icone?: { sha: string; tipo: string }
  /**
   * The icon as a data URL (1.4.18), read from the server and checked on this device against
   * the SHA-256 the listing signs. Absent: no icon, or bytes that did not match.
   */
  iconUrl?: string
  membros: number
  novos7d: number
  publicadoEm: number
  autor: string
  anuncio: AnuncioAssinado
  segredo: string
  linkId: string
}

export interface ListingState {
  estado: "visivel" | "contestado" | "escondido"
  signer: string
  publicadoEm: number
  /** The signed listing as the server keeps it. Checked before anything is taken from it. */
  anuncio?: AnuncioAssinado
}

/** What `beforeRoleChange` did: re-signed by this account, not possible (the cap), or nothing to do. */
export type AntesDoCargo = "resigned" | "limit" | "none"

/** The server's refusal codes, as the keys of error codes (`codigosDeErro.ts`). */
const FRASES: Record<string, string> = {
  "explorar-off": "explore is not available on this server",
  "explorar-sem-poder": "you may not change this community in explore",
  "explorar-limite": "too many public communities",
  "explorar-canal": "this community cannot be listed",
  "explorar-grande": "the explore icon is too large",
  "explorar-ritmo": "too many explore requests",
  "explorar-cheio": "explore is full",
  "explorar-escondido": "orwell hid this listing",
}

export class Explore {
  readonly #p: PortaDoExplorar
  /** The last icon sync asked per community, for `syncIcon` to wait on. */
  readonly #iconSyncs = new Map<string, Promise<void>>()

  constructor(porta: PortaDoExplorar) {
    this.#p = porta
  }

  available(): boolean {
    return this.#p.serverCapabilities().includes(CAPACIDADE_EXPLORAR)
  }

  #exigir(): void {
    if (!this.available()) throw new Error("explore is not available on this server")
  }

  /** Founder or administrator by this device's own state, of a whole community. */
  canManage(canal: string): boolean {
    if (!this.#p.eComunidade(canal) || !this.#p.grupoDe(canal)) return false
    const eu = this.#p.identity().address
    return this.#p.fundador(canal) === eu || this.#p.cargosDe(canal, eu).includes(CARGO_ADMIN)
  }

  #origem(): string {
    return origemDoServidorDe(this.#p.identity().address)
  }

  async #pedir<R>(rota: RotaAssinadaDoExplorar, corpo: unknown): Promise<R> {
    let resposta: Response
    try {
      resposta = await this.#p.buscar(`${this.#origem()}${rota}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(assinarPedido(this.#p.identity(), rota, corpo)),
        credentials: "omit",
        referrerPolicy: "no-referrer",
      })
    } catch {
      throw new Error("could not reach the homeserver")
    }
    const json = (await resposta.json().catch(() => ({}))) as R & { ok?: boolean; code?: string }
    if (json.ok === false) throw new Error(FRASES[json.code ?? ""] ?? "the server refused the explore listing")
    return json
  }

  /**
   * The whole index, verified here. Listings that fail are dropped and counted.
   *
   * `oficial` (1.4.13): the server's public community, from page 1, kept only when it is the
   * common room this server announced in `hello.ok`. Not a listing: nothing to verify, the
   * server is its authority by design. A server without one, or an older one, gives none.
   */
  async index(): Promise<{ listings: ListingRead[]; rejected: number; oficial?: OficialNoExplorar }> {
    this.#exigir()
    const listings: ListingRead[] = []
    let rejected = 0
    let oficial: OficialNoExplorar | undefined
    for (let pagina = 1, paginas = 1; pagina <= paginas && pagina <= 20; pagina++) {
      const resposta = await this.#p.buscar(`${this.#origem()}${ROTAS_DO_EXPLORAR.indice}?pagina=${pagina}`, { credentials: "omit", referrerPolicy: "no-referrer" })
      const json = (await resposta.json()) as { paginas?: number; anuncios?: unknown[]; ok?: boolean; oficial?: unknown }
      if (json.ok === false) throw new Error("explore is not available on this server")
      paginas = json.paginas ?? 1
      if (pagina === 1) oficial = this.#oficial(json.oficial)
      for (const bruto of json.anuncios ?? []) {
        const item = AnuncioNoIndice.safeParse(bruto)
        const lido = item.success ? await this.#verificar(item.data) : null
        if (lido) listings.push(lido)
        else rejected++
      }
    }
    await this.#readIcons(listings)
    return oficial ? { listings, rejected, oficial } : { listings, rejected }
  }

  /** Verified icons by their SHA-256: the bytes of a hash never change, so one read serves the session. */
  readonly #icons = new Map<string, string>()

  /** Fills `iconUrl` of the listings that name an icon, a few at a time. A listing whose icon fails keeps none. */
  async #readIcons(listings: ListingRead[]): Promise<void> {
    const withIcon = listings.filter((l) => l.icone !== undefined)
    for (let i = 0; i < withIcon.length; i += ICONS_AT_A_TIME) {
      await Promise.all(
        withIcon.slice(i, i + ICONS_AT_A_TIME).map(async (listing) => {
          const url = await this.#verifiedIcon(listing.icone!)
          if (url) listing.iconUrl = url
        }),
      )
    }
  }

  /**
   * One icon from the server, as a data URL. The listing signs the SHA-256 and the type: bytes
   * with another hash, another type or over the cap are dropped, so the server cannot put a
   * different image on a community's card.
   */
  async #verifiedIcon(icone: { sha: string; tipo: string }): Promise<string | undefined> {
    const kept = this.#icons.get(icone.sha)
    if (kept) return kept
    try {
      const resposta = await this.#p.buscar(`${this.#origem()}${ROTAS_DO_EXPLORAR.icone}/${icone.sha}`, { credentials: "omit", referrerPolicy: "no-referrer" })
      if (!resposta.ok) return undefined
      const bytes = new Uint8Array(await resposta.arrayBuffer())
      if (bytes.length === 0 || bytes.length > EXPLORAR_ICONE_MAX_BYTES) return undefined
      if (typeFromBytes(bytes) !== icone.tipo || toBase64(sha256(bytes)) !== icone.sha) return undefined
      const url = dataUrlOf(icone.tipo, bytes)
      if (this.#icons.size >= ICONS_KEPT_MAX) this.#icons.clear()
      this.#icons.set(icone.sha, url)
      return url
    } catch {
      return undefined
    }
  }

  #oficial(bruto: unknown): OficialNoExplorar | undefined {
    if (typeof bruto !== "object" || bruto === null) return undefined
    const { canal, membros, icone } = bruto as { canal?: unknown; membros?: unknown; icone?: unknown }
    const anunciada = this.#p.salaComum?.() ?? null
    if (typeof canal !== "string" || anunciada === null || canal !== anunciada) return undefined
    const contagem = typeof membros === "number" && Number.isFinite(membros) && membros >= 0 ? Math.floor(membros) : 0
    const valido = typeof icone === "string" && icone.length <= ICONE_DO_OFICIAL_MAX && ICONE_DO_OFICIAL.test(icone)
    return valido ? { canal, membros: contagem, icone } : { canal, membros: contagem }
  }

  async #verificar(item: AnuncioNoIndice): Promise<ListingRead | null> {
    const lido = await verificarAnuncio(item.anuncio)
    if (!lido.ok) return null
    const c = lido.corpo
    if (!verificarProvaDeCargo(c.canal, item.fundador, c.autor, item.prova)) return null
    return {
      canal: c.canal,
      nome: c.nome,
      descricao: c.descricao,
      ...(c.icone ? { icone: c.icone } : {}),
      membros: item.membros,
      novos7d: item.novos7d,
      publicadoEm: item.publicadoEm,
      autor: c.autor,
      anuncio: item.anuncio,
      segredo: c.convite.segredo,
      linkId: c.convite.token.linkId,
    }
  }

  async stateOf(canal: string): Promise<ListingState | null> {
    this.#exigir()
    const r = await this.#pedir<{ canais: Record<string, ListingState | null> }>(ROTAS_DO_EXPLORAR.estado, { canais: [canal] })
    return r.canais[canal] ?? null
  }

  /**
   * The listing state of many communities in ONE `estado` request (1.4.11): what a member's
   * app reads to say that a community is public in Explore. Only this account's communities go to the server,
   * at most `ESTADOS_POR_PEDIDO`; the server answers only where this account is seated. The
   * answer keeps only the listed ones, and only when the signed listing verifies and names this
   * community and the signer: the server cannot make a private community look public.
   */
  async listedStates(canais: readonly string[]): Promise<Record<string, ListingState>> {
    this.#exigir()
    const meus = new Set(this.#p.canais())
    const pedir = [...new Set(canais)].filter((c) => meus.has(c) && this.#p.eComunidade(c)).slice(0, ESTADOS_POR_PEDIDO)
    if (pedir.length === 0) return {}
    const r = await this.#pedir<{ canais: Record<string, ListingState | null> }>(ROTAS_DO_EXPLORAR.estado, { canais: pedir })
    const listados: Record<string, ListingState> = {}
    for (const canal of pedir) {
      const estado = r.canais?.[canal]
      if (!estado?.anuncio) continue
      const lido = await verificarAnuncio(estado.anuncio)
      if (!lido.ok || lido.corpo.canal !== canal || lido.corpo.autor !== estado.signer) continue
      listados[canal] = estado
    }
    return listados
  }

  async freeSlots(): Promise<number> {
    this.#exigir()
    const r = await this.#pedir<{ minhas: number }>(ROTAS_DO_EXPLORAR.estado, { canais: [] })
    return Math.max(0, EXPLORAR_POR_CONTA - r.minhas)
  }

  /**
   * The role proof from this device's own book: the stored `role.assign` that made each of us
   * admin, rebuilt as it was signed, with the writer's device chain from the group's tree.
   */
  proofFor(canal: string, autor = this.#p.identity().address): EloDeCargo[] | null {
    const fundador = this.#p.fundador(canal)
    if (fundador === autor) return []
    const grupo = this.#p.grupoDe(canal)
    if (!grupo || !fundador) return null
    const elos: EloDeCargo[] = []
    for (let sujeito: string = autor, passos = 0; sujeito !== fundador; passos++) {
      if (passos >= 3) return null
      const elo = this.#eloDe(canal, sujeito, grupo)
      if (!elo || !(elo.payload["roles"] as string[]).includes(CARGO_ADMIN)) return null
      elos.unshift(elo)
      sujeito = elo.por
    }
    return verificarProvaDeCargo(canal, fundador, autor, elos) ? elos : null
  }

  /** The stored `role.assign` of `sujeito`, rebuilt as it was signed, with the writer's device chain from the tree. */
  #eloDe(canal: string, sujeito: string, grupo: GroupSession): EloDeCargo | null {
    const c = this.#p.vault().contents
    const carimbo = c.channelMemberRolesAt?.[canal]?.[sujeito]
    const roles = c.channelMemberRoles[canal]?.[sujeito] ?? []
    if (!carimbo?.por || carimbo.autoria === undefined) return null
    const ap = (carimbo.autoria as { ap?: string }).ap
    const cadeia = leavesOf(grupo.state.ratchetTree, carimbo.por as UserAddress)
      .map((folha) => credentialAtLeaf(grupo.state.ratchetTree, folha))
      .find((cred) => cred && toBase64(cred.deviceKey) === ap)
    if (!cadeia) return null
    return {
      por: carimbo.por,
      ck: toBase64(cadeia.accountKey),
      cert: toBase64(cadeia.signature),
      payload: { t: "role.assign", subject: sujeito, roles: [...roles], assignedAt: carimbo.at, autoria: carimbo.autoria },
    }
  }

  /**
   * Publish or edit. An icon without bytes is one the server already keeps (a re-sign).
   * `iconDataUrl` (1.4.18): the community's icon as the interface holds it. One the server
   * cannot take (`iconFromDataUrl`) is left out: the community is published without an icon.
   * `link`: the listing's own invite link, kept as it is (`syncIcon`). Absent: a new link.
   */
  async publish(
    canal: string,
    request: { description: string; icon?: { bytes?: Uint8Array; tipo: ListingIconType; sha: string }; iconDataUrl?: string },
    link?: CorpoDoAnuncio["convite"],
  ): Promise<void> {
    const fromDataUrl = request.icon === undefined && request.iconDataUrl !== undefined ? iconFromDataUrl(request.iconDataUrl) : undefined
    const icon = request.icon ?? fromDataUrl
    const escolha = { description: request.description, ...(icon ? { icon } : {}) }
    this.#exigir()
    if (!this.canManage(canal)) throw new Error("you may not change this community in explore")
    if (escolha.description.length > EXPLORAR_DESCRICAO_MAX) throw new Error("the explore description is not valid")
    const prova = this.proofFor(canal)
    if (!prova) throw new Error("the proof of the role is missing")
    const nome = (this.#p.nomeDoEspaco(canal) ?? "").slice(0, 100)
    if (!nome) throw new Error("this community cannot be listed")
    const convite = link ?? (await this.#newLink(canal))
    const eu = this.#p.identity()
    const anuncio = assinarAnuncio(eu, {
      v: 1,
      canal,
      nome,
      descricao: escolha.description,
      ...(escolha.icon ? { icone: { sha: escolha.icon.sha, tipo: escolha.icon.tipo } } : {}),
      convite,
      autor: eu.address,
      em: Date.now(),
    })
    await this.#pedir(ROTAS_DO_EXPLORAR.publicar, { anuncio, prova, ...(escolha.icon?.bytes ? { icone: toBase64(escolha.icon.bytes) } : {}) })
  }

  /** A link for the listing, valid for the longest a link lives. */
  async #newLink(canal: string): Promise<CorpoDoAnuncio["convite"]> {
    const ligacoes = this.#p.ligacoes()
    const url = await ligacoes.create(canal, { origin: this.#origem(), validadeMs: 30 * 86_400_000, publica: true })
    const guardada = ligacoes.storedFromUrl(url)
    if (!guardada) throw new Error("the server refused the explore listing")
    return { segredo: guardada.segredo, token: guardada.convite }
  }

  /**
   * Re-sign the community's listing with this account (1.4.11): the same description and
   * icon, the name from this device, and a new invite link made here. The slot moves to this
   * account. Used when the signer loses the role (`beforeRoleChange`) and to renew the link.
   * The listing is checked first: the server never chooses what this account signs.
   */
  async takeOver(canal: string): Promise<void> {
    const estado = await this.stateOf(canal)
    if (!estado?.anuncio) throw new Error("this community cannot be listed")
    const lido = await verificarAnuncio(estado.anuncio)
    if (!lido.ok || lido.corpo.canal !== canal || lido.corpo.autor !== estado.signer) throw new Error("the explore listing did not verify")
    const icone = lido.corpo.icone
    await this.publish(canal, {
      description: lido.corpo.descricao,
      ...(icone ? { icon: { sha: icone.sha, tipo: icone.tipo as ListingIconType } } : {}),
    })
  }

  /**
   * Make the listing's icon the community's icon (1.4.18). The interface calls this for a
   * public community when it starts and when the icon changes, with the icon it holds (`null`:
   * the community has none). Only for a visible listing. The signer's app brings any change.
   * Another administrator's app only fills a listing that has no icon (1.4.20): listings
   * published before 1.4.19 have none, and their signer may not open a newer app. It re-signs
   * the listing with its own account, and never replaces or removes an icon the listing has: a
   * device that has not yet read the community's new icon must not put the old one back.
   * The description and the first publication stay, and so does the listing's invite link while
   * it has days left: a community holds at most 20 links, and an icon must not spend one each
   * time it changes. "same": the listing already has this icon, nothing was sent. "none":
   * nothing this account may send now (not public, another administrator's icon, no free slot,
   * or an icon the server cannot take; the listing keeps the one it has).
   *
   * One at a time per community (1.4.19): a call waits for the one before it, so it reads the
   * listing that one left. Two calls for the same icon at once publish once, and the second
   * answers "same".
   */
  syncIcon(canal: string, iconDataUrl: string | null): Promise<"updated" | "same" | "none"> {
    const antes = this.#iconSyncs.get(canal) ?? Promise.resolve()
    const este = antes.then(
      () => this.#syncIcon(canal, iconDataUrl),
      () => this.#syncIcon(canal, iconDataUrl),
    )
    const fim = este.then(
      () => undefined,
      () => undefined,
    )
    this.#iconSyncs.set(canal, fim)
    void fim.then(() => {
      if (this.#iconSyncs.get(canal) === fim) this.#iconSyncs.delete(canal)
    })
    return este
  }

  async #syncIcon(canal: string, iconDataUrl: string | null): Promise<"updated" | "same" | "none"> {
    if (!this.available() || !this.canManage(canal)) return "none"
    const next = iconDataUrl === null ? undefined : iconFromDataUrl(iconDataUrl)
    if (iconDataUrl !== null && !next) return "none"
    const estado = await this.stateOf(canal)
    if (!estado?.anuncio || estado.estado !== "visivel") return "none"
    const lido = await verificarAnuncio(estado.anuncio)
    if (!lido.ok || lido.corpo.canal !== canal || lido.corpo.autor !== estado.signer) return "none"
    if (lido.corpo.icone?.sha === next?.sha) return "same"
    const signer = estado.signer === this.#p.identity().address
    if (!signer && (lido.corpo.icone !== undefined || next === undefined)) return "none"
    const convite = lido.corpo.convite
    const keep = convite.token.expira - Date.now() > RENOVAR_SIGNATARIO_MS && this.#p.ligacoes().letsIn(canal, convite.token)
    try {
      await this.publish(canal, { description: lido.corpo.descricao, ...(next ? { icon: next } : {}) }, keep ? convite : undefined)
    } catch (erro) {
      // Another administrator's account at its 4 listings: the signer's app, or another administrator, fills it.
      if (!signer && (erro as Error).message === "too many public communities") return "none"
      throw erro
    }
    return "updated"
  }

  /**
   * Before this device removes the admin role from `sujeito`, or removes `sujeito` from the
   * community (`papeis` empty): when `sujeito` signed the listing, re-sign it here first, so it
   * stays in Explore. "limit" when this account already has 4 listings: the listing will leave
   * Explore unless another administrator takes it (members contest it, `autoridadeMudou`).
   */
  async beforeRoleChange(canal: string, sujeito: string, papeis: readonly string[]): Promise<AntesDoCargo> {
    if (!this.available() || papeis.includes(CARGO_ADMIN) || !this.canManage(canal) || sujeito === this.#p.identity().address) return "none"
    const estado = await this.stateOf(canal)
    if (!estado || estado.signer !== sujeito || estado.estado === "escondido") return "none"
    try {
      await this.takeOver(canal)
      return "resigned"
    } catch (erro) {
      if ((erro as Error).message === "too many public communities") return "limit"
      throw erro
    }
  }

  readonly #porVer = new Set<string>()

  /**
   * The roles of a community changed on this device (a role write). Once, a little later:
   * when the listing's signer no longer has the role here, this device sends the newer signed
   * `role.assign` ("contest"). The server checks it against the listing's proof and hides the
   * listing until an administrator re-signs it (7 days, then it is deleted).
   */
  autoridadeMudou(canal: string): void {
    if (!this.available() || !this.#p.eComunidade(canal) || this.#porVer.has(canal)) return
    this.#porVer.add(canal)
    this.#p.agendar(() => {
      this.#porVer.delete(canal)
      void this.#contestarSePreciso(canal).catch(() => {})
    }, ESPERA_DA_AUTORIDADE_MS + Math.floor(Math.random() * ESPERA_JITTER_MS))
  }

  async #contestarSePreciso(canal: string): Promise<boolean> {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) return false
    const estado = await this.stateOf(canal)
    if (!estado || estado.estado !== "visivel" || estado.signer === this.#p.fundador(canal)) return false
    if (this.#p.cargosDe(canal, estado.signer).includes(CARGO_ADMIN)) return false
    const contestacao = this.#eloDe(canal, estado.signer, grupo)
    if (!contestacao) return false
    await this.#pedir(ROTAS_DO_EXPLORAR.contestar, { canal, contestacao })
    return true
  }

  readonly #saidasPorVer = new Set<string>()

  /**
   * A member left the community (their `member.left`, 1.4.11). A leaver keeps their roles in
   * every vault, so `autoridadeMudou` never sees it. A little later, when the leaver signed the
   * listing: an administrator's or the founder's device re-signs it with its own account
   * (`takeOver`), so it stays in Explore; when that is not possible (no free slot, or this device
   * does not manage the community), this device asks the server to contest it. The server checks
   * that the signer is no longer subscribed, hides the listing, and deletes it after 7 days.
   * A device that does not manage the community waits longer, to give the administrators the
   * first turn.
   */
  signatarioSaiu(canal: string, quem: string): void {
    if (!this.available() || !this.#p.eComunidade(canal) || quem === this.#p.identity().address || this.#saidasPorVer.has(canal)) return
    this.#saidasPorVer.add(canal)
    const espera = ESPERA_DA_AUTORIDADE_MS + Math.floor(Math.random() * ESPERA_JITTER_MS) + (this.canManage(canal) ? 0 : ESPERA_DOS_ADMINS_MS)
    this.#p.agendar(() => {
      this.#saidasPorVer.delete(canal)
      void this.depoisDaSaida(canal, quem).catch(() => {})
    }, espera)
  }

  /** What `signatarioSaiu` does when its wait ends. Public for tests. */
  async depoisDaSaida(canal: string, quem: string): Promise<"resigned" | "contested" | "none"> {
    if (!this.#p.grupoDe(canal)) return "none"
    const estado = await this.stateOf(canal)
    if (!estado || estado.signer !== quem || estado.estado === "escondido") return "none"
    if (this.canManage(canal)) {
      try {
        await this.takeOver(canal)
        return "resigned"
      } catch {
        // At the cap, or refused: the listing must not stay signed by someone who left.
      }
    }
    if (estado.estado !== "visivel") return "none"
    await this.#pedir(ROTAS_DO_EXPLORAR.contestar, { canal, saida: quem })
    return "contested"
  }

  /** For tests: the same check `autoridadeMudou` makes, now. True when a contest was sent. */
  contestNow(canal: string): Promise<boolean> {
    return this.#contestarSePreciso(canal)
  }

  /**
   * Renew the links of the listings this device may manage (1.4.11). A listing's link lives
   * 30 days; before it ends, the signer's devices re-sign it with a new link, and any other
   * administrator does it in the last days. Returns the communities re-signed.
   */
  async renew(agora = Date.now()): Promise<string[]> {
    if (!this.available()) return []
    const meus = this.#p.canais().filter((c) => this.canManage(c)).slice(0, 50)
    if (meus.length === 0) return []
    const r = await this.#pedir<{ canais: Record<string, ListingState | null> }>(ROTAS_DO_EXPLORAR.estado, { canais: meus })
    const eu = this.#p.identity().address
    const feitos: string[] = []
    for (const canal of meus) {
      const estado = r.canais[canal]
      if (!estado?.anuncio || estado.estado === "escondido") continue
      const lido = await verificarAnuncio(estado.anuncio)
      if (!lido.ok || lido.corpo.canal !== canal) continue
      const token = lido.corpo.convite.token
      // A link whose maker's device left lets nobody in, whatever its date (1.4.20, G-3).
      const falta = this.#p.ligacoes().letsIn(canal, token) ? token.expira - agora : 0
      if (falta > (estado.signer === eu ? RENOVAR_SIGNATARIO_MS : RENOVAR_OUTROS_MS)) continue
      try {
        await this.takeOver(canal)
        feitos.push(canal)
      } catch {
        // At the cap, or refused: another administrator may take it; it is tried again next time.
      }
    }
    return feitos
  }

  #renovacao = false

  /** Start the renewal loop once: now (after a short wait) and every `RENOVAR_CADA_MS`. */
  startRenewal(): void {
    if (this.#renovacao) return
    this.#renovacao = true
    const volta = (ms: number): void =>
      this.#p.agendar(() => {
        void this.renew()
          .catch(() => {})
          .finally(() => volta(RENOVAR_CADA_MS))
      }, ms)
    volta(30_000 + Math.floor(Math.random() * 30_000))
  }

  async withdraw(canal: string): Promise<void> {
    this.#exigir()
    if (!this.canManage(canal)) throw new Error("you may not change this community in explore")
    await this.#pedir(ROTAS_DO_EXPLORAR.retirar, { canal, prova: this.proofFor(canal) ?? [] })
  }

  /**
   * Report a listing (1.4.9, target `anuncio`): the SHA-256 of its exact signed text. No message
   * goes with it. The server keeps the listing's text with the report, as evidence.
   */
  async report(listing: ListingRead, escolha: { motivo: number; nota: string; boaFe: boolean }): Promise<void> {
    if (!escolha.boaFe) throw new Error("the report needs the good-faith confirmation")
    if (escolha.motivo === 8 && escolha.nota.trim() === "") throw new Error("the report needs a note")
    const lido = await verificarAnuncio(listing.anuncio)
    if (!lido.ok) throw new Error("the explore listing did not verify")
    const resumo = toBase64(sha256(new TextEncoder().encode(lido.anuncio.corpo)))
    const corpo = {
      v: 1,
      motivo: escolha.motivo,
      nota: escolha.nota,
      boaFe: true,
      canal: lido.corpo.canal,
      denunciado: lido.corpo.autor,
      alvo: { tipo: "anuncio", resumo, em: lido.corpo.em },
      itens: [],
      denunciada: -1,
      versao: "1.4.11",
      fundador: null,
      copia: null,
    }
    await enviarPedidoAssinado(this.#origem(), assinarPedido(this.#p.identity(), ROTAS_DA_DENUNCIA.enviar, corpo), this.#p.buscar)
  }

  /** Join from a listing: verified again, then the invite link inside it. */
  async join(listing: ListingRead): Promise<string> {
    const lido = await verificarAnuncio(listing.anuncio)
    if (!lido.ok || lido.corpo.canal !== listing.canal) throw new Error("the explore listing did not verify")
    if (this.#p.grupoDe(listing.canal)) return listing.canal
    const url = formatarLigacao(this.#origem(), listing.canal, lido.corpo.convite.token.linkId, fromBase64(lido.corpo.convite.segredo))
    return this.#p.ligacoes().join(url)
  }
}
