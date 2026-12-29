import {
  epochOf,
  leafDeclares,
  leavesOf,
  memberAccounts,
  ownLeafIsStale,
  publishableGroupInfo,
  removeMembers,
  renewOwnLeaf,
  rotateEpoch,
  type EntradaExterna,
  type GroupSession,
} from "@enclave/crypto"
import {
  CAPACIDADE_LIGACOES_DE_CONVITE,
  EXTENSAO_LIGACAO_DE_CONVITE,
  LIGACAO_FOLGA_MS,
  abrirCartao,
  assinarConvite,
  assinarProva,
  chavesDaLigacao,
  LIGACOES_POR_CANAL_MAX,
  codificarEntrada,
  estadoDoConvite,
  formatarLigacao,
  fromBase64,
  lerLigacao,
  novoSegredo,
  selarCartao,
  toBase64,
  verificarConvite,
  verificarConviteSincrono,
  type ChaveDoCanal,
  type ClientFrame,
  type ConviteAssinado,
  type Identity,
  type Payload,
  type Power,
  type ServerFrame,
  type UserAddress,
} from "@enclave/protocol"
import type { Vault, VaultContents } from "../vault.js"
import { estaRevogado } from "../revogacao.js"
import { staleLeaves, type StaleLeaf } from "./leafRenewal.js"
import { umSoCommit } from "./pecasDosAparelhos.js"

/**
 * Invite links that work with nobody online (1.4.9, slice L4). The core side: make a link,
 * share its secret with the group, keep its card fresh, revoke it, join by it, and judge
 * who came in by an external commit (layer 2).
 *
 * Layer 1 (the token and the link proof) runs in `receive` on every device and on the server
 * before the commit is accepted, so it never forks the group. Layer 2 needs this device's own
 * state (roles, revocations, bans, clock): it never refuses a commit; it removes the person.
 *
 * State lives in the vault under `ligacoesDeConvite` and `intrusosPorLigacao` (fields declared
 * here, the way `apelidos.ts` does it). No field on the session.
 */

export const LIGACAO_VALIDADE_PADRAO_MS = 7 * 86_400_000
/** Random wait before a refresh or a removal, so the devices that all saw the same epoch do not all send. */
const ESPALHAR_MS = 1_500
/** How long the arrivals by link wait for one resend of a big icon: a burst of joins costs one. */
const BIG_ICON_MS = 3_000
/** A join tries the card this many times, this far apart: the server allows 6 takes a minute. */
const TOMADAS_MAX = 4
const ESPERA_ENTRE_TOMADAS_MS = 2_000
/** How many times a join commits again after the server refused its external commit (1.4.11). */
const ENTRADAS_MAX = 3

export interface LigacaoGuardada {
  segredo: string
  convite: ConviteAssinado
  /** Set when revoked, by anyone, on this device. A revoked link is kept to judge late joins. */
  revogadaEm?: number
  /**
   * The link of an Explore listing (1.4.11): public already, since the listing carries it whole.
   * Only such a link travels inside the other links' cards (`ConteudoDoCartao.l`).
   */
  publica?: true
}

interface ComLigacoes {
  ligacoesDeConvite?: Record<string, Record<string, LigacaoGuardada>>
  /** People who came in by an external commit that failed layer 2, per channel: never shown as members. */
  intrusosPorLigacao?: Record<string, Record<string, number>>
}

function registo(contents: VaultContents): VaultContents & ComLigacoes {
  return contents as VaultContents & ComLigacoes
}

/** What the card holds, sealed: the GroupInfo, and the cofre key so the joiner reads the state at once. */
interface ConteudoDoCartao {
  v: 1
  g: string
  c?: ChaveDoCanal
  /**
   * The community's live Explore listing links (1.4.11): secret and signed token. A link's
   * secret came in the group (`invite.link`) to the members of that moment only, so a stranger
   * who joined by a private link with nobody online did not know the listing's link, and the
   * next "Join" from Explore got a stale card. The listing's link is public already (the
   * listing carries it whole); a private link never travels here. A client before 1.4.11
   * ignores the field.
   */
  l?: { s: string; t: Record<string, unknown> }[]
}

export interface PortaDasLigacoes {
  identity(): Identity
  vault(): Vault
  flush(): Promise<void>
  serverCapabilities(): string[]
  send(frame: ClientFrame): void
  await(kind: ServerFrame["t"], timeoutMs?: number): Promise<ServerFrame>
  grupoDe(canal: string): GroupSession | undefined
  /** A group this device keeps sealed (a phone, 1.4.0): opening it costs, so a background pass leaves it. */
  selado(canal: string): boolean
  channels(): string[]
  /** A community: not a direct, a feed, the account channel or the common room. */
  eComunidade(canal: string): boolean
  podeEm(canal: string, address: string, poder: Power): boolean
  fundador(canal: string): string | undefined
  enviarPayload(canal: string, payload: Payload): Promise<void>
  commitar(canal: string, montar: (grupo: GroupSession) => Promise<{ commit: Uint8Array; session: GroupSession } | null>): Promise<boolean>
  announceLocalEpoch(canal: string): void
  chaveDoCofre(canal: string): ChaveDoCanal | undefined
  /** Brings the channel cofre up to date, making its key if this device is the first capable writer. */
  escreverCofre(canal: string): Promise<void>
  /** Asks the members for the profiles this device lacks (a card brings no portrait). */
  pedirPerfis(canal: string): void
  /** Sends our profile to the channel even if it went before: someone came in by a card, with no portrait. */
  publicarPerfil(canal: string): Promise<unknown>
  /** Says the community banner again when its icon is too big for the cofre (1.4.21). */
  tellBigIcon(canal: string): Promise<void>
  /** Seats the other devices of this account in a community this one just joined (1.4.21). */
  seatOwnDevices(canal: string): Promise<void>
  receberChaveDoCofre(canal: string, chave: ChaveDoCanal): void
  /** The common room's join, after the card is in hand (`SalaComumMls`). */
  entrarComCartao(canal: string, cartao: Uint8Array, dados: (folha: Uint8Array) => Uint8Array): Promise<boolean>
  agendar(fn: () => void, ms: number): void
  registar(detalhe: string, canal: string): void
}

export interface LigacaoVisivel {
  linkId: string
  por: string
  em: number
  expira: number
  revogada: boolean
  /** The whole link again, to copy (1.4.15). Only when `linksOf` gets the origin; the secret stays in the fragment. */
  url?: string
}

/** When the device that just came in by a link publishes the link's card again (1.4.11). */
export const REFRESCAR_DEPOIS_DE_ENTRAR_MS = [2_000, 6_000, 12_000, 30_000, 60_000] as const
/** For this long after coming in by a link, this device also refreshes the card after each epoch change (1.4.11). */
export const JANELA_DE_QUEM_ENTROU_MS = 10 * 60_000

export class InviteLinks {
  readonly #p: PortaDasLigacoes
  readonly #refrescosMarcados = new Set<string>()
  /** Communities with a resend of the icon waiting. */
  readonly #iconsWaiting = new Set<string>()
  /** When this device came in by a link, per community: it keeps that link's card current for a while. */
  readonly #entreiPorLigacao = new Map<string, number>()

  constructor(porta: PortaDasLigacoes) {
    this.#p = porta
  }

  #todas(canal: string): Record<string, LigacaoGuardada> {
    const vault = this.#p.vault()
    if (!vault.unlocked) return {}
    return registo(vault.contents).ligacoesDeConvite?.[canal] ?? {}
  }

  #guardar(canal: string, ligacao: LigacaoGuardada): void {
    const contents = registo(this.#p.vault().contents)
    const doCanal = { ...(contents.ligacoesDeConvite?.[canal] ?? {}), [ligacao.convite.linkId]: ligacao }
    contents.ligacoesDeConvite = { ...contents.ligacoesDeConvite, [canal]: doCanal }
  }

  /** The secret and token this device keeps for a link URL it made or used. */
  storedFromUrl(url: string): LigacaoGuardada | undefined {
    const lida = lerLigacao(url)
    return lida ? this.#todas(lida.canal)[lida.linkId] : undefined
  }

  /** The links this device holds for a community. With `origem`, each one carries its URL, built from the stored secret. */
  linksOf(canal: string, origem?: string): LigacaoVisivel[] {
    return Object.values(this.#todas(canal)).map((l) => ({
      linkId: l.convite.linkId,
      por: l.convite.por,
      em: l.convite.em,
      expira: l.convite.expira,
      revogada: l.revogadaEm !== undefined || !this.#makerIsHere(canal, l.convite),
      ...(origem === undefined ? {} : { url: formatarLigacao(origem, canal, l.convite.linkId, fromBase64(l.segredo)) }),
    }))
  }

  /**
   * Whether the device that signed the link is still in the community. The members ask this
   * of everyone who comes in (`#intruso`), so a link without it lets in nobody (1.4.20, G-3).
   */
  #makerIsHere(canal: string, convite: ConviteAssinado): boolean {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) return true
    return leavesOf(grupo.state.ratchetTree, convite.por as UserAddress).some(
      (folha) => toBase64(deviceKeyOf(grupo, folha) ?? new Uint8Array()) === convite.ap,
    )
  }

  /** Whether this link still lets people in, as far as this device knows. For the Explore listing that carries it. */
  letsIn(canal: string, convite: ConviteAssinado): boolean {
    return this.#todas(canal)[convite.linkId]?.revogadaEm === undefined && this.#makerIsHere(canal, convite)
  }

  /**
   * Revoke the links that a removed device of this account made (1.4.20, G-3). They looked alive:
   * the server handed the card out, the person came in, and every member removed them.
   * After each device removal, and on each connection for what a dropped one left.
   */
  async revokeLinksOfRemovedDevices(): Promise<void> {
    if (!this.#p.vault().unlocked || !this.#p.serverCapabilities().includes(CAPACIDADE_LIGACOES_DE_CONVITE)) return
    const eu = this.#p.identity().address
    for (const canal of this.#p.channels()) {
      if (!this.#p.eComunidade(canal) || this.#p.selado(canal)) continue
      for (const { convite, revogadaEm } of Object.values(this.#todas(canal))) {
        if (convite.por !== eu || revogadaEm !== undefined || convite.expira < Date.now()) continue
        if (estaRevogado(this.#p.vault().contents, eu, convite.ap)) await this.revoke(canal, convite.linkId).catch(() => {})
      }
    }
  }

  /** People this device judged as intruders in this channel (layer 2). */
  intrudersOf(canal: string): string[] {
    const vault = this.#p.vault()
    return vault.unlocked ? Object.keys(registo(vault.contents).intrusosPorLigacao?.[canal] ?? {}) : []
  }

  /**
   * The gate (decision OC5 of the Explore plan): links only while every leaf of the founder and of every
   * administrator declares the capability. An older admin device could not judge joins.
   */
  gateOpen(canal: string): boolean {
    return this.gateBlockers(canal)?.length === 0
  }

  /**
   * The leaves that close the gate, or `null` when this device has no group here.
   * A device of this account that this device already removed (`revokedDevices`) does not
   * count: the server refuses it, and its leaf is on its way out of the tree.
   */
  gateBlockers(canal: string): StaleLeaf[] | null {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) return null
    const fundador = this.#p.fundador(canal)
    const eu = this.#p.identity().address
    const contents = this.#p.vault().contents
    return staleLeaves(grupo, (address) => address === fundador || this.#p.podeEm(canal, address, "gerircargos")).filter(
      (folha) => folha.address !== eu || !estaRevogado(contents, eu, folha.device),
    )
  }

  /**
   * Write this device's leaf again when it says less than this client can do: the
   * leaf of a device that joined on an older version, or was seated from an old key package,
   * stayed old after the update. See `leafRenewal.ts`. Returns whether a commit went out.
   */
  async #renovarAMinhaFolha(canal: string): Promise<boolean> {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo || !ownLeafIsStale(grupo)) return false
    const renovou = await this.#p.commitar(canal, async (atual) => {
      if (!ownLeafIsStale(atual)) return null
      const renovado = await renewOwnLeaf(atual)
      return { commit: umSoCommit(renovado.commits), session: renovado.session }
    })
    if (renovou) this.#p.announceLocalEpoch(canal)
    return renovou
  }

  /**
   * On each connection and each sync pass: renew this device's leaf in the communities where
   * this account is the founder or an administrator, one at a time. Those are the leaves the
   * gate reads, on this device and on every other administrator's. A sealed group waits
   * for `create`, which renews before it reads the gate.
   */
  async renewOwnLeaves(): Promise<void> {
    if (!this.#p.vault().unlocked) return
    const eu = this.#p.identity().address
    for (const canal of this.#p.channels()) {
      if (!this.#p.eComunidade(canal) || this.#p.selado(canal)) continue
      if (eu !== this.#p.fundador(canal) && !this.#p.podeEm(canal, eu, "gerircargos")) continue
      await this.#renovarAMinhaFolha(canal).catch(() => {})
    }
  }

  #todasAsFolhasDeclaram(grupo: GroupSession): boolean {
    const arvore = grupo.state.ratchetTree
    for (let folha = 0; folha * 2 < arvore.length; folha++) {
      if (arvore[folha * 2]?.nodeType === "leaf" && !leafDeclares(arvore, folha, EXTENSAO_LIGACAO_DE_CONVITE)) return false
    }
    return true
  }

  async #cartaoSelado(canal: string, grupo: GroupSession, segredo: Uint8Array, linkId: string): Promise<{ epoch: number; card: string }> {
    const chave = this.#p.chaveDoCofre(canal)
    const agora = Date.now()
    const todas = this.#todas(canal)
    const outras = Object.values(todas)
      .filter((l) => l.publica && l.convite.linkId !== linkId && estadoDoConvite(l.convite, { agora, revogados: revogadas(todas) }) === "valido")
      .map((l) => ({ s: l.segredo, t: l.convite as unknown as Record<string, unknown> }))
    const conteudo: ConteudoDoCartao = {
      v: 1,
      g: toBase64(await publishableGroupInfo(grupo)),
      ...(chave ? { c: chave } : {}),
      ...(outras.length > 0 ? { l: outras } : {}),
    }
    const epoch = epochOf(grupo)
    const selado = selarCartao(segredo, { canal, linkId, epoch }, new TextEncoder().encode(JSON.stringify(conteudo)))
    return { epoch: Number(epoch), card: toBase64(selado) }
  }

  /**
   * The listing links a card carried (`ConteudoDoCartao.l`), checked as `received` checks a link from the
   * group: the token verifies for this community and the secret gives its id. Returns the live
   * ones now kept; a link this device already knows (or knows as revoked) is left as it is.
   */
  #aprenderDoCartao(canal: string, lista: ConteudoDoCartao["l"]): LigacaoGuardada[] {
    if (!Array.isArray(lista)) return []
    const novas: LigacaoGuardada[] = []
    for (const item of lista.slice(0, LIGACOES_POR_CANAL_MAX)) {
      if (typeof item?.s !== "string" || typeof item.t !== "object" || item.t === null) continue
      const convite = verificarConviteSincrono(item.t, { canal })
      if (!convite) continue
      try {
        if (chavesDaLigacao(fromBase64(item.s)).linkId !== convite.linkId) continue
      } catch {
        continue
      }
      if (this.#todas(canal)[convite.linkId]) continue
      if (estadoDoConvite(convite, { agora: Date.now(), revogados: new Set() }) !== "valido") continue
      const ligacao: LigacaoGuardada = { segredo: item.s, convite, publica: true }
      this.#guardar(canal, ligacao)
      novas.push(ligacao)
    }
    return novas
  }

  /** Seal and put this link's card for the group's current epoch, and wait for the server's answer. */
  async #publicarCartaoDe(canal: string, segredo: Uint8Array, linkId: string): Promise<void> {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) return
    const { epoch, card } = await this.#cartaoSelado(canal, grupo, segredo, linkId)
    this.#p.send({ t: "link.card.put", channel: canal, linkId, epoch, card })
    await this.#resultado()
  }

  async #resultado(): Promise<Extract<ServerFrame, { t: "link.result" }>> {
    const frame = await this.#p.await("link.result", 15_000)
    if (frame.t !== "link.result") throw new Error("the server did not answer in time")
    return frame
  }

  /** Make a link for this community. Returns the URL; the secret is only in its fragment. */
  async create(canal: string, opcoes: { origin: string; validadeMs?: number; publica?: boolean }): Promise<string> {
    if (!this.#p.serverCapabilities().includes(CAPACIDADE_LIGACOES_DE_CONVITE)) throw new Error("this server does not open invite links")
    if (!this.#p.grupoDe(canal)) throw new Error("not a member of this channel", { cause: { channel: canal } })
    if (!this.#p.eComunidade(canal)) throw new Error("you may not invite in this channel", { cause: { channel: canal } })
    const eu = this.#p.identity()
    if (!this.#p.podeEm(canal, eu.address, "convidar")) throw new Error("you may not invite in this channel", { cause: { channel: canal } })
    // This device first: its own leaf may still say what an older version wrote. A commit
    // that fails (no connection) throws with its own code: the gate would refuse this device anyway.
    await this.#renovarAMinhaFolha(canal)
    const antigas = this.gateBlockers(canal) ?? []
    if (antigas.length > 0) {
      /*
        Whose device is old decides what the person can do. Only devices of this
        account: the person opens Orwell there, or removes the device (Error 393, with the
        device keys in `cause` so the interface names them). Another administrator's: that
        person has to update (Error 384).
      */
      if (antigas.every((folha) => folha.address === eu.address)) {
        throw new Error("a device of this account cannot check invite links yet", { cause: { channel: canal, devices: antigas.map((folha) => folha.device) } })
      }
      throw new Error("an administrator's device cannot check invite links yet", { cause: { channel: canal } })
    }
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) throw new Error("not a member of this channel", { cause: { channel: canal } })
    // The state a joiner reads with nobody online is the cofre's: up to date, and with a key, before the first card.
    await this.#p.escreverCofre(canal).catch(() => {})
    const segredo = novoSegredo()
    const chaves = chavesDaLigacao(segredo)
    const em = Date.now()
    const convite = assinarConvite(eu, {
      v: 1,
      canal,
      linkId: chaves.linkId,
      linkPub: toBase64(chaves.linkPub),
      por: eu.address,
      em,
      expira: em + Math.min(opcoes.validadeMs ?? LIGACAO_VALIDADE_PADRAO_MS, 30 * 86_400_000),
      escopo: "comunidade",
    })
    const { epoch, card } = await this.#cartaoSelado(canal, grupo, segredo, chaves.linkId)
    this.#p.send({ t: "link.put", channel: canal, token: convite, epoch, card })
    const resposta = await this.#resultado()
    if (!resposta.ok) throw new Error(fraseDaRecusa(resposta.reason), { cause: { channel: canal } })
    this.#guardar(canal, { segredo: toBase64(segredo), convite, ...(opcoes.publica ? { publica: true as const } : {}) })
    // A listing's link: the other links' cards again, so each one carries it (`ConteudoDoCartao.l`)
    // and a stranger who comes in by an older link keeps it alive with nobody online.
    const agora = Date.now()
    for (const outra of opcoes.publica ? Object.values(this.#todas(canal)) : []) {
      if (outra.convite.linkId === chaves.linkId) continue
      if (estadoDoConvite(outra.convite, { agora, revogados: revogadas(this.#todas(canal)) }) !== "valido") continue
      if (outra.convite.por !== this.#p.fundador(canal) && !this.#p.podeEm(canal, outra.convite.por, "convidar")) continue
      await this.#publicarCartaoDe(canal, fromBase64(outra.segredo), outra.convite.linkId).catch(() => {})
    }
    await this.#p.flush()
    if (this.#todasAsFolhasDeclaram(grupo)) {
      await this.#p.enviarPayload(canal, { t: "invite.link", linkId: chaves.linkId, segredo: toBase64(segredo), convite: convite as unknown as Record<string, unknown> })
    }
    return formatarLigacao(opcoes.origin, canal, chaves.linkId, segredo)
  }

  /** Revoke a link: the server forgets it, the group learns it, and the epoch turns so a card in the wild is stale. */
  async revoke(canal: string, linkId: string): Promise<void> {
    const ligacao = this.#todas(canal)[linkId]
    const eu = this.#p.identity().address
    if (ligacao && ligacao.convite.por !== eu && !this.#p.podeEm(canal, eu, "convidar")) {
      throw new Error("you may not invite in this channel", { cause: { channel: canal } })
    }
    this.#p.send({ t: "link.revoke", channel: canal, linkId })
    const resposta = await this.#resultado()
    if (!resposta.ok && resposta.reason !== "unknown") throw new Error(fraseDaRecusa(resposta.reason), { cause: { channel: canal } })
    if (ligacao) this.#guardar(canal, { ...ligacao, revogadaEm: Date.now() })
    await this.#p.flush()
    const grupo = this.#p.grupoDe(canal)
    if (grupo && this.#todasAsFolhasDeclaram(grupo)) await this.#p.enviarPayload(canal, { t: "invite.link.revoke", linkId, em: Date.now() })
    const rodou = await this.#p.commitar(canal, async (atual) => {
      const rodado = await rotateEpoch(atual)
      return { commit: umSoCommit(rodado.commits), session: rodado.session }
    })
    if (rodou) this.#p.announceLocalEpoch(canal)
  }

  /**
   * Join by a link, alone. Returns the channel. Throws with the sentence key of the error code
   * when the link is malformed, revoked or expired, or its card does not open.
   */
  async join(url: string): Promise<string> {
    const lida = lerLigacao(url)
    if (!lida) throw new Error("the invite link is not valid")
    const { canal, linkId, segredo } = lida
    if (this.#p.channels().includes(canal)) return canal
    if (!this.#p.serverCapabilities().includes(CAPACIDADE_LIGACOES_DE_CONVITE)) throw new Error("this server does not open invite links")
    /*
      Take, open, commit; and again when the commit is refused (1.4.11). Between the take and
      the commit the epoch can move (a member's commit, someone leaving): the card taken was
      sealed for the old epoch, the server refuses the external commit, and the next card comes
      within `ESPALHAR_MS`. A card that does not open is not retried: it is the server's swap
      (Erro 381), and taking again changes nothing.
    */
    let conteudo: ConteudoDoCartao | null = null
    for (let tentativa = 0; ; tentativa++) {
      const resposta = await this.#tomar(canal, linkId)
      if (!resposta?.card || !resposta.token || resposta.epoch === undefined) {
        throw new Error("the invite link is no longer valid", { cause: { channel: canal } })
      }
      const lido = await verificarConvite(resposta.token, { canal })
      if (!lido.ok || lido.convite.linkId !== linkId) throw new Error("the invite link card did not open", { cause: { channel: canal } })
      const epoch = BigInt(resposta.epoch)
      const aberto = abrirCartao(segredo, { canal, linkId, epoch }, fromBase64(resposta.card))
      conteudo = aberto ? lerConteudo(aberto) : null
      if (!conteudo) throw new Error("the invite link card did not open", { cause: { channel: canal } })
      const convite = lido.convite
      const dados = (folha: Uint8Array): Uint8Array =>
        codificarEntrada({ v: 1, convite, prova: toBase64(assinarProva(segredo, { canal, epoch, folha })) })
      // The secret first: the join publishes the next card of this link right after the commit.
      this.#guardar(canal, { segredo: toBase64(segredo), convite })
      this.#entreiPorLigacao.set(canal, Date.now())
      if (await this.#p.entrarComCartao(canal, fromBase64(conteudo.g), dados)) break
      if (tentativa + 1 >= ENTRADAS_MAX) throw new Error("the invite link card did not open", { cause: { channel: canal } })
      await new Promise<void>((resolve) => this.#p.agendar(resolve, ESPERA_ENTRE_TOMADAS_MS))
    }
    // The account's other devices, as after making a channel: they came only with the next pass, up to ten minutes later (1.4.21).
    void this.#p.seatOwnDevices(canal).catch(() => {})
    // The cofre key after the join: kept with the channel, and the state read under it at once.
    if (conteudo.c) this.#p.receberChaveDoCofre(canal, conteudo.c)
    // Asked again a little later too: right after the join the members may not have our leaf yet.
    for (const ms of [0, 3_000]) this.#p.agendar(() => this.#p.pedirPerfis(canal), ms)
    // The card of the new epoch for THIS link, at once and confirmed (1.4.11): a phone closed
    // right after the join left the card sealed for the old epoch, and the next stranger got
    // "no longer valid". This device holds the secret and just came in by this very link, so
    // it needs no roles to keep it alive; a link whose maker lost the power is judged by the
    // members anyway (layer 2). The general refresh below and its retries still run.
    await this.#publicarCartaoDe(canal, segredo, linkId).catch(() => {})
    // The other live links the card carried: kept, and their cards refreshed the same way.
    for (const outra of this.#aprenderDoCartao(canal, conteudo.l)) {
      await this.#publicarCartaoDe(canal, fromBase64(outra.segredo), outra.convite.linkId).catch(() => {})
    }
    await this.#refrescarAgora(canal, true)
    // Again a little later: right after the join this device may not know the founder and the roles
    // yet (the gate and the maker's power read them), and with nobody else awake the card stays stale.
    for (const ms of REFRESCAR_DEPOIS_DE_ENTRAR_MS) this.#p.agendar(() => void this.#refrescarAgora(canal, true).catch(() => {}), ms)
    return canal
  }

  /**
   * Take the card, and wait a little when there is none: right after an epoch change the card
   * is stale until a device refreshes it (within `ESPALHAR_MS`), and the server answers "no card".
   */
  async #tomar(canal: string, linkId: string): Promise<Extract<ServerFrame, { t: "link.card" }> | null> {
    for (let tentativa = 0; tentativa < TOMADAS_MAX; tentativa++) {
      if (tentativa > 0) await new Promise<void>((resolve) => this.#p.agendar(resolve, ESPERA_ENTRE_TOMADAS_MS))
      this.#p.send({ t: "link.take", channel: canal, linkId })
      const resposta = await this.#p.await("link.card", 15_000)
      if (resposta.t === "link.card" && resposta.card) return resposta
    }
    return null
  }

  /** A link's secret or its revocation, from the group. Never shown. */
  received(canal: string, sender: string, payload: Payload): void {
    if (payload.t === "invite.link") {
      const convite = verificarConviteSincrono(payload.convite, { canal })
      if (!convite || convite.linkId !== payload.linkId || convite.por !== sender) return
      let segredo: Uint8Array
      try {
        segredo = fromBase64(payload.segredo)
        if (chavesDaLigacao(segredo).linkId !== payload.linkId) return
      } catch {
        return
      }
      if (this.#todas(canal)[payload.linkId]) return
      this.#guardar(canal, { segredo: payload.segredo, convite })
    } else if (payload.t === "invite.link.revoke") {
      const ligacao = this.#todas(canal)[payload.linkId]
      if (!ligacao || ligacao.revogadaEm !== undefined) return
      if (sender !== ligacao.convite.por && !this.#p.podeEm(canal, sender, "convidar")) return
      this.#guardar(canal, { ...ligacao, revogadaEm: payload.em })
    }
  }

  /** After an epoch change on a channel: refresh the cards this device keeps, and judge who came in alone. */
  /**
   * Live or in a catch-up: a device that was offline when the stranger came in still judges, so an
   * administrator who comes back later removes them. In a catch-up the link's expiry and revocation
   * are judged at the event's server minute, not now.
   */
  async onEpoch(canal: string, entrada: EntradaExterna | undefined, aoVivo: boolean, minuto?: number): Promise<void> {
    this.scheduleRefresh(canal)
    this.#esquecerQuemSaiu(canal)
    if (!entrada || !this.#p.eComunidade(canal)) return
    const intruso = await this.#julgar(canal, entrada, aoVivo || minuto === undefined ? Date.now() : minuto * 60_000)
    // A joiner by card has no portrait: our name, once, so they see who we are (the Welcome path brings it in the portrait).
    if (!intruso && aoVivo && entrada.address !== this.#p.identity().address) {
      this.#p.agendar(() => void this.#p.publicarPerfil(canal).catch(() => {}), Math.floor(Math.random() * ESPALHAR_MS))
    }
    // In a catch-up too: they may have come in with nobody here to say it.
    if (intruso || entrada.address === this.#p.identity().address || this.#iconsWaiting.has(canal)) return
    this.#iconsWaiting.add(canal)
    this.#p.agendar(() => {
      this.#iconsWaiting.delete(canal)
      void this.#p.tellBigIcon(canal).catch(() => {})
    }, BIG_ICON_MS)
  }

  /** An intruder no longer in the tree is forgotten: if someone seats them properly later, they show. */
  #esquecerQuemSaiu(canal: string): void {
    const vault = this.#p.vault()
    const grupo = this.#p.grupoDe(canal)
    if (!vault.unlocked || !grupo) return
    const contents = registo(vault.contents)
    const marcados = contents.intrusosPorLigacao?.[canal]
    if (!marcados) return
    const presentes = memberAccounts(grupo.state.ratchetTree)
    const ficam = Object.fromEntries(Object.entries(marcados).filter(([address]) => presentes.has(address as UserAddress)))
    if (Object.keys(ficam).length === Object.keys(marcados).length) return
    contents.intrusosPorLigacao = { ...contents.intrusosPorLigacao, [canal]: ficam }
  }

  scheduleRefresh(canal: string): void {
    if (Object.keys(this.#todas(canal)).length === 0 || this.#refrescosMarcados.has(canal)) return
    this.#refrescosMarcados.add(canal)
    this.#p.agendar(() => {
      this.#refrescosMarcados.delete(canal)
      const entrei = this.#entreiPorLigacao.get(canal)
      void this.#refrescarAgora(canal, entrei !== undefined && Date.now() - entrei < JANELA_DE_QUEM_ENTROU_MS).catch(() => {})
    }, Math.floor(Math.random() * ESPALHAR_MS))
  }

  /**
   * Seal and put a fresh card for each live link this device holds. Who may: a device that may
   * invite (the maker's own included), or the device that just came in by that link (it holds
   * the secret anyway, and is the only one awake when a stranger joins at night).
   */
  async #refrescarAgora(canal: string, acabeiDeEntrar: boolean): Promise<void> {
    const grupo = this.#p.grupoDe(canal)
    if (!grupo || !this.gateOpen(canal)) return
    const eu = this.#p.identity().address
    const agora = Date.now()
    const possoConvidar = this.#p.podeEm(canal, eu, "convidar")
    for (const ligacao of Object.values(this.#todas(canal))) {
      if (estadoDoConvite(ligacao.convite, { agora, revogados: revogadas(this.#todas(canal)) }) !== "valido") continue
      if (!possoConvidar && !acabeiDeEntrar) continue
      // A link whose maker lost the power to invite is not kept alive: joins through it are removed anyway.
      if (ligacao.convite.por !== this.#p.fundador(canal) && !this.#p.podeEm(canal, ligacao.convite.por, "convidar")) continue
      if (!this.#makerIsHere(canal, ligacao.convite)) continue
      const { epoch, card } = await this.#cartaoSelado(canal, grupo, fromBase64(ligacao.segredo), ligacao.convite.linkId)
      this.#p.send({ t: "link.card.put", channel: canal, linkId: ligacao.convite.linkId, epoch, card })
    }
  }

  /**
   * Layer 2. The person is an intruder when the join carried no token, or the token's device is
   * not a member, or its maker may not invite here, or this device knows the link as revoked,
   * or it is expired or not yet valid (with clock slack), or the person is banned. An intruder
   * is noted (never shown) and removed by the first device that may expel.
   */
  async #julgar(canal: string, entrada: EntradaExterna, agora: number): Promise<boolean> {
    if (!this.#intruso(canal, entrada, agora)) return false
    const grupo = this.#p.grupoDe(canal)
    const aparelho = grupo && deviceKeyOf(grupo, entrada.leaf)
    if (!grupo || !aparelho) return false
    // A member with another device here stays one: only the leaf that came in goes (1.4.20, G-3).
    if (leavesOf(grupo.state.ratchetTree, entrada.address).length === 1) {
      const contents = registo(this.#p.vault().contents)
      const doCanal = { ...(contents.intrusosPorLigacao?.[canal] ?? {}), [entrada.address]: Date.now() }
      contents.intrusosPorLigacao = { ...contents.intrusosPorLigacao, [canal]: doCanal }
    }
    this.#p.registar(`${canal}: ${entrada.address} came in by an invite link this device does not accept; removing`, canal)
    const eu = this.#p.identity().address
    if (!this.#p.podeEm(canal, eu, "expulsar")) return true
    await new Promise<void>((resolve) => this.#p.agendar(resolve, Math.floor(Math.random() * ESPALHAR_MS)))
    const removeu = await this.#p.commitar(canal, async (atual) => {
      const folhas = leavesOf(atual.state.ratchetTree, entrada.address).filter(
        (folha) => toBase64(deviceKeyOf(atual, folha) ?? new Uint8Array()) === toBase64(aparelho),
      )
      if (folhas.length === 0) return null
      const remocao = await removeMembers(atual, folhas)
      return { commit: umSoCommit(remocao.commits), session: remocao.session }
    })
    if (removeu) this.#p.announceLocalEpoch(canal)
    return true
  }

  #intruso(canal: string, entrada: EntradaExterna, agora: number): boolean {
    const convite = entrada.convite
    if (!convite) return true
    const grupo = this.#p.grupoDe(canal)
    if (!grupo) return false
    if (!this.#makerIsHere(canal, convite)) return true
    if (convite.por !== this.#p.fundador(canal) && !this.#p.podeEm(canal, convite.por, "convidar")) return true
    const revogadasAntes = new Set(
      Object.values(this.#todas(canal))
        .filter((l) => l.revogadaEm !== undefined && l.revogadaEm <= agora + LIGACAO_FOLGA_MS)
        .map((l) => l.convite.linkId),
    )
    const estado = estadoDoConvite(convite, { agora, revogados: revogadasAntes, folgaMs: LIGACAO_FOLGA_MS })
    if (estado !== "valido") return true
    const banimento = (this.#p.vault().contents.banimentos?.[canal] as Record<string, { banned?: boolean }> | undefined)?.[entrada.address]
    return banimento?.banned === true
  }
}

/** The gate, pure: no leaf of an account that `manda` (founder or administrator) lacks the capability. */
export function portaoDasLigacoes(grupo: GroupSession, manda: (address: string) => boolean): boolean {
  return staleLeaves(grupo, manda).length === 0
}

function revogadas(todas: Record<string, LigacaoGuardada>): Set<string> {
  return new Set(Object.values(todas).filter((l) => l.revogadaEm !== undefined).map((l) => l.convite.linkId))
}

function lerConteudo(bytes: Uint8Array): ConteudoDoCartao | null {
  try {
    const lido = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as Partial<ConteudoDoCartao>
    if (lido.v !== 1 || typeof lido.g !== "string") return null
    return lido as ConteudoDoCartao
  } catch {
    return null
  }
}

function deviceKeyOf(grupo: GroupSession, folha: number): Uint8Array | undefined {
  const no = grupo.state.ratchetTree[folha * 2]
  return no?.nodeType === "leaf" ? no.leaf.signaturePublicKey : undefined
}

/** The server's refusal, as the key of an error code. */
function fraseDaRecusa(reason: string | undefined): string {
  switch (reason) {
    case "revoked":
    case "expired":
      return "the invite link is no longer valid"
    case "no-seat":
      return "not a member of this channel"
    case "too-many":
      return "this community has too many invite links"
    case "rate":
      return "too many invite requests"
    default:
      return "the server refused the invite link"
  }
}
