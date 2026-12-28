import {
  CARTAO_SELADO_MAX_BYTES,
  LIGACOES_POR_CANAL_MAX,
  fromBase64,
  toBase64,
  canonicalBytes,
  lerEntrada,
  verificarConvite,
  verificarConviteSincrono,
  verificarProva,
  type ClientFrame,
  type ConviteAssinado,
  type ServerFrame,
} from "@enclave/protocol"
import type { DatabaseSync } from "node:sqlite"
import { entradaExternaEmClaro } from "./cabecalho-mls.js"

/**
 * Invite links that work with nobody online (1.4.9, slice L3).
 *
 * The server keeps, per link, the maker's signed token and the newest sealed card. It
 * cannot open the card (the key is in the link's fragment, which never reaches it) and
 * it cannot make the joiner's proof. What it does: check the token is the maker's, that
 * the link is alive (not revoked, not expired), that a card is for the epoch this channel
 * expects next, and hand the card out with a temporary seat for the external commit.
 * The members decide the rest (layers 1 and 2, see `ligacaoDeConvite.ts`).
 */

type FrameDeLigacao = Extract<ClientFrame, { t: "link.put" | "link.card.put" | "link.take" | "link.revoke" }>
type Resposta = Extract<ServerFrame, { t: "link.result" | "link.card" }>

export interface PortasDasLigacoes {
  /** The connection: what was taken on it is remembered against it, and dies with it. */
  dono: object
  /** The account of this connection, when logged in. */
  conta(): string | null
  /** Whether this device of this account was revoked. */
  aparelhoRevogado(aparelho: string): boolean
  sentado(canal: string): boolean
  /** The epoch the channel accepts its next commit in, when known. */
  epochDoCanal(canal: string): number | undefined
  fundador(canal: string): string | undefined
  /** May this connection send commits (not an old client)? */
  confiavel(): boolean
  /** A per-account, per-minute cap. */
  dentroDoTecto(balde: string, porMinuto: number): boolean
  lugarTemporario(canal: string): void
  enviar(frame: Resposta): void
}

/** Takes per account per minute: a person joins a few communities, not a hundred. */
export const TOMADAS_POR_MINUTO = 6
/** Puts per account per minute (a new link, a refresh, a revoke). */
export const ESCRITAS_POR_MINUTO = 30

export class LigacoesDeConvite {
  readonly #db: DatabaseSync
  readonly #agora: () => number
  /** Whether an account removed this device. A link it signed lets nobody in: the members remove who used it (G-3). */
  readonly #removido: (conta: string, aparelho: string) => boolean
  /** The link each connection took per channel: its external commit must carry that link. */
  readonly #tomadas = new WeakMap<object, Map<string, string>>()

  constructor(db: DatabaseSync, agora: () => number = Date.now, removido: (conta: string, aparelho: string) => boolean = () => false) {
    this.#db = db
    this.#agora = agora
    this.#removido = removido
    db.exec(`
      CREATE TABLE IF NOT EXISTS ligacoes_de_convite (
        channel   TEXT NOT NULL,
        link_id   TEXT NOT NULL,
        por       TEXT NOT NULL,
        token     TEXT NOT NULL,
        expira    INTEGER NOT NULL,
        epoch     INTEGER NOT NULL,
        card      BLOB NOT NULL,
        PRIMARY KEY (channel, link_id)
      );
      CREATE TABLE IF NOT EXISTS ligacoes_revogadas (
        channel   TEXT NOT NULL,
        link_id   TEXT NOT NULL,
        at_second INTEGER NOT NULL,
        PRIMARY KEY (channel, link_id)
      );
    `)
  }

  /** The token of a live link (not revoked, not expired), or nothing. For Explore: a listing carries a live link. */
  viva(canal: string, linkId: string): ConviteAssinado | undefined {
    if (this.revogada(canal, linkId)) return undefined
    const linha = this.#linha(canal, linkId)
    if (!linha || linha.expira < this.#agora()) return undefined
    const convite = JSON.parse(linha.token) as ConviteAssinado
    return this.#removido(convite.por, convite.ap) ? undefined : convite
  }

  revogada(canal: string, linkId: string): boolean {
    return !!this.#db.prepare("SELECT 1 AS ok FROM ligacoes_revogadas WHERE channel = ? AND link_id = ?").get(canal, linkId)
  }

  #linha(canal: string, linkId: string): { por: string; token: string; expira: number; epoch: number; card: Uint8Array } | undefined {
    return this.#db.prepare("SELECT por, token, expira, epoch, card FROM ligacoes_de_convite WHERE channel = ? AND link_id = ?").get(canal, linkId) as
      | { por: string; token: string; expira: number; epoch: number; card: Uint8Array }
      | undefined
  }

  #apagar(canal: string, linkId: string): void {
    this.#db.prepare("DELETE FROM ligacoes_de_convite WHERE channel = ? AND link_id = ?").run(canal, linkId)
  }

  /** Links past their end. A quiet community kept who made each one, and its sealed card, for ever (K-6). */
  sweep(): number {
    return this.#db.prepare("DELETE FROM ligacoes_de_convite WHERE expira < ?").run(this.#agora()).changes as number
  }

  #vivas(canal: string): number {
    const agora = this.#agora()
    this.#db.prepare("DELETE FROM ligacoes_de_convite WHERE channel = ? AND expira < ?").run(canal, agora)
    return (this.#db.prepare("SELECT COUNT(*) AS n FROM ligacoes_de_convite WHERE channel = ?").get(canal) as { n: number }).n
  }

  /**
   * Layer 1 of a link join, on the server, before the commit is accepted as the epoch's (see
   * `ligacaoNaEntrada` in the cryptographic core: the same rule). The commit must carry the
   * token of the link this connection took, byte for byte as stored, still alive, and a proof
   * by the link key over this channel, the commit's epoch and the joiner's leaf. A commit the
   * members would refuse never takes the epoch, so it cannot jam the channel.
   */
  commitDeLigacao(dono: object, canal: string, bytes: Uint8Array): boolean {
    const linkId = this.#tomadas.get(dono)?.get(canal)
    if (!linkId || this.revogada(canal, linkId)) return false
    const linha = this.#linha(canal, linkId)
    if (!linha || !this.viva(canal, linkId)) return false
    const claro = entradaExternaEmClaro(bytes)
    if (!claro || new TextDecoder().decode(claro.grupo) !== canal) return false
    const entrada = lerEntrada(claro.dados)
    if (!entrada) return false
    const convite = verificarConviteSincrono(entrada.convite, { canal })
    if (!convite || convite.linkId !== linkId) return false
    const guardado = JSON.parse(linha.token) as ConviteAssinado
    if (toBase64(canonicalBytes(guardado)) !== toBase64(canonicalBytes(convite))) return false
    return verificarProva(fromBase64(convite.linkPub), { canal, epoch: claro.epoch, folha: claro.folha }, fromBase64(entrada.prova))
  }

  async tratar(portas: PortasDasLigacoes, frame: FrameDeLigacao): Promise<void> {
    const conta = portas.conta()
    if (!conta) return
    const canal = frame.channel
    const recusa = (linkId: string, reason: string, epoch?: number) =>
      portas.enviar({ t: "link.result", channel: canal, linkId, ok: false, reason, ...(epoch !== undefined ? { epoch } : {}) })
    const aceite = (linkId: string) => portas.enviar({ t: "link.result", channel: canal, linkId, ok: true })

    if (frame.t === "link.take") {
      const vazio = () => portas.enviar({ t: "link.card", channel: canal, linkId: frame.linkId })
      if (!portas.confiavel() || !portas.dentroDoTecto("ligacoes-tomadas", TOMADAS_POR_MINUTO)) return vazio()
      if (this.revogada(canal, frame.linkId)) return vazio()
      const linha = this.#linha(canal, frame.linkId)
      if (!linha) return vazio()
      if (linha.expira < this.#agora()) {
        this.#apagar(canal, frame.linkId)
        return vazio()
      }
      if (!this.viva(canal, frame.linkId)) return vazio()
      const esperada = portas.epochDoCanal(canal)
      if (esperada !== undefined && linha.epoch !== esperada) return vazio()
      portas.lugarTemporario(canal)
      const tomadas = this.#tomadas.get(portas.dono) ?? new Map<string, string>()
      tomadas.set(canal, frame.linkId)
      this.#tomadas.set(portas.dono, tomadas)
      portas.enviar({ t: "link.card", channel: canal, linkId: frame.linkId, token: JSON.parse(linha.token) as ConviteAssinado, epoch: linha.epoch, card: toBase64(linha.card) })
      return
    }

    const linkId = frame.t === "link.put" ? frame.token.linkId : frame.linkId
    if (!portas.dentroDoTecto("ligacoes-escritas", ESCRITAS_POR_MINUTO)) return recusa(linkId, "rate")
    if (!portas.sentado(canal)) return recusa(linkId, "no-seat")

    if (frame.t === "link.revoke") {
      const linha = this.#linha(canal, linkId)
      if (linha && linha.por !== conta && portas.fundador(canal) !== conta) return recusa(linkId, "not-yours")
      if (!linha && portas.fundador(canal) !== conta && !this.revogada(canal, linkId)) return recusa(linkId, "unknown")
      this.#db.prepare("INSERT OR IGNORE INTO ligacoes_revogadas (channel, link_id, at_second) VALUES (?, ?, ?)").run(canal, linkId, Math.floor(this.#agora() / 1000))
      this.#apagar(canal, linkId)
      return aceite(linkId)
    }

    if (this.revogada(canal, linkId)) return recusa(linkId, "revoked")
    let card: Uint8Array
    try {
      card = fromBase64(frame.card)
    } catch {
      return recusa(linkId, "unknown")
    }
    if (card.length === 0 || card.length > CARTAO_SELADO_MAX_BYTES) return recusa(linkId, "unknown")
    const esperada = portas.epochDoCanal(canal)
    if (esperada !== undefined && frame.epoch !== esperada) return recusa(linkId, "stale-epoch", esperada)

    if (frame.t === "link.card.put") {
      const linha = this.#linha(canal, linkId)
      if (!linha) return recusa(linkId, "unknown")
      if (linha.expira < this.#agora()) {
        this.#apagar(canal, linkId)
        return recusa(linkId, "expired")
      }
      if (frame.epoch < linha.epoch) return recusa(linkId, "stale-epoch", linha.epoch)
      this.#db.prepare("UPDATE ligacoes_de_convite SET epoch = ?, card = ? WHERE channel = ? AND link_id = ?").run(frame.epoch, card, canal, linkId)
      return aceite(linkId)
    }

    // link.put: the token must be this account's, for this channel, signed by a device the account
    // certified (the chain) and did not revoke.
    const lido = await verificarConvite(frame.token, { canal })
    if (!lido.ok || lido.convite.por !== conta || portas.aparelhoRevogado(lido.convite.ap)) return recusa(linkId, "token")
    if (lido.convite.expira < this.#agora()) return recusa(linkId, "expired")
    const existente = this.#linha(canal, linkId)
    if (!existente && this.#vivas(canal) >= LIGACOES_POR_CANAL_MAX) return recusa(linkId, "too-many")
    this.#db
      .prepare(
        `INSERT INTO ligacoes_de_convite (channel, link_id, por, token, expira, epoch, card) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (channel, link_id) DO UPDATE SET epoch = excluded.epoch, card = excluded.card`,
      )
      .run(canal, linkId, conta, JSON.stringify(lido.convite), lido.convite.expira, frame.epoch, card)
    aceite(linkId)
  }
}
