/*
  Moderation in MLS communities: the ban (A-015, 1.4.0, moved here from
  `session.ts` in 1.4.11), the timeout and slow mode (1.4.11), and the
  "Joined" date of the Members tab.

  The server only carries ciphertext. It cannot refuse a message because the
  author is timed out or writes too often: every honest receiving device does,
  in server order, against the rules in force at that point (`recusaNaChegada`).
  The author's own app refuses first (`recusaNoEnvio`), so an honest person sees
  why, and an altered app only reaches the devices that still follow the rule.

  Old apps (1.4.9 and before) ignore both rules: they drop the new fields on
  read (`role.assign.mute`, `channel.meta.slow`) and keep reading the community.
  The interface tells admins so.

  Rules are pure and live in the protocol (`moderacao.ts`). This module holds
  the state in the vault and asks the session through a port.
*/
import {
  instanteDoModoLento,
  instanteDoSilencio,
  lentoDemais,
  mensagemPrecisaDeEscrita,
  MUTE_MAX_MS,
  modoLentoValido,
  podeBanirEm,
  podeSilenciarEm,
  silenciadoEm,
  silencioRecusa,
  DEFAULT_ROOM,
  type EstadoDePermissoes,
  type Payload,
  type Power,
  type UserAddress,
} from "@enclave/protocol"
import { leavesOf, removeMembers, type GroupSession } from "@enclave/crypto"
import { banEntryWins } from "../banOrder.js"
import { entradasDoCanal, type StoredPayload, type Vault } from "../vault.js"
import { competingStamp, FILL_ONLY_STAMP, laterAct } from "./actStamps.js"
import { moderationFacts, moderationKind } from "./moderationRelay.js"
import { umSoCommit } from "./pecasDosAparelhos.js"

/** The keys `send` throws. Stable: the interface maps each one to an error code. */
export const ERRO_SILENCIADO = "you are timed out in this community"
export const ERRO_MODO_LENTO = "slow mode is on in this room, wait before you write again"
export const ERRO_NAO_PODE_SILENCIAR = "you may not time out this person here"
export const ERRO_DURACAO_DO_SILENCIO = "the timeout length is not valid"
export const ERRO_NAO_PODE_MODO_LENTO = "you may not change slow mode in this room"

export interface PortaDaModeracao {
  vault(): Vault
  eu(): string
  /** The permissions state of this channel, as the session builds it. */
  estado(channel: string): EstadoDePermissoes
  /** The powers of `address` here, in `sala` when given (overrides applied). */
  poderesEm(channel: string, address: string, sala?: string): readonly Power[]
  /** This device is in the channel (an MLS group or the public room). */
  membro(channel: string): boolean
  /** An MLS community: not a direct, not a feed, not the account channel, not the public room. */
  comunidade(channel: string): boolean
  grupoDe(channel: string): GroupSession | undefined
  commitar(channel: string, montar: (grupo: GroupSession) => Promise<{ commit: Uint8Array; session: GroupSession } | null>): Promise<boolean>
  anunciarEpoca(channel: string): void
  cargosDe(channel: string, address: string): string[]
  /** Whether this account may give `subject` exactly `roles` here (the 1.4.7 order rules, `podeAtribuir`). */
  podeAtribuir(channel: string, subject: string, roles: string[]): boolean
  enviar(channel: string, payload: Payload): Promise<void>
  /** Republish a room with this slow mode, everything else as it stands. */
  publicarModoLento(channel: string, room: string, segundos: number): Promise<void>
  membrosDe(channel: string): string[]
  /** When this community was founded (`room.created`), and when this device took its first place there, when known. */
  desde(channel: string): { fundador?: string | undefined; fundacao?: number | undefined; lugar?: number | undefined }
  /** The vault changed outside a record write: save it. */
  gravar(): void
  membrosMudaram(channel: string): void
  descartado(channel: string, detail: string, code: "muted-dropped" | "slow-mode-dropped"): void
  agora(): number
  /** The best server time this device knows, for stored stamps (`actStamps.ts`). */
  relogio(): number
}

/** How a ban, a timeout or slow mode arrived (1.4.20): its bound stamp, its `seq`, and the payload as its author signed it. */
export interface ActoDeModeracao {
  ef?: number
  order?: number
  signed?: Payload
}

/** What is stored of it. The signed payload is what a newcomer gets (H-3). */
function doActo(acto: ActoDeModeracao): { ef?: number; order?: number; signed?: StoredPayload } {
  return {
    ...(acto.ef !== undefined ? { ef: acto.ef } : {}),
    ...(acto.order !== undefined && acto.order >= 0 ? { order: acto.order } : {}),
    ...(acto.signed !== undefined ? { signed: structuredClone(acto.signed) as unknown as StoredPayload } : {}),
  }
}

/** One person timed out here, for the Moderation tab. */
export interface Silenciado {
  address: string
  ate: number
  por: string
  at: number
}

export class Moderacao {
  readonly #p: PortaDaModeracao
  /** The time of the last message kept, by channel, room and author, for slow mode. Seeded from the vault. */
  readonly #ultimas = new Map<string, number>()

  constructor(porta: PortaDaModeracao) {
    this.#p = porta
  }

  // ------------------------------------------------------------------- the ban

  /**
   * A ban, or the lifting of one, heard in an MLS channel. It counts when its
   * author may ban the subject now (`podeBanirEm`, the rule of the public room
   * too) and it is newer than the one held. The author's own client removes the
   * subject's leaves (`banir`); every client refuses to admit a banned account
   * and removes it again when someone admits it anyway (`tirarBanidos`).
   * Returns false when the author may not, as this device knows the roles now.
   */
  aoBanimento(channel: string, por: string, subject: string, ban: { banned: boolean; at: number }, acto: ActoDeModeracao = {}): boolean {
    if (!this.#p.vault().unlocked) return true
    if (!podeBanirEm(this.#p.estado(channel), por, subject)) return false
    this.guardarBanimento(channel, subject, { banned: ban.banned, at: ban.at, ...doActo(acto) }, por)
    return true
  }

  /**
   * Whether this account may do the moderation act this payload carries (`moderationKind`),
   * as this device knows the roles now: the rules above, for what is passed on (H-3).
   */
  podeFazer(channel: string, address: string, payload: Readonly<Record<string, unknown>>): boolean {
    const estado = this.#p.estado(channel)
    const kind = moderationKind(payload)
    if (kind === "slow") return estado.fundador !== null && this.#p.poderesEm(channel, address, String(payload["room"])).includes("gerirsalas")
    const subject = String(payload["subject"])
    return kind === "ban" ? podeBanirEm(estado, address, subject) : kind === "mute" && podeSilenciarEm(estado, address, subject)
  }

  /**
   * The bans, timeouts and slow mode this device may say itself, for the join cascade
   * (H-3): with the date they were made, so they never beat a later act.
   */
  paraRepublicar(channel: string): Payload[] {
    return moderationFacts(this.#p.vault().contents, channel, (address) => this.#p.cargosDe(channel, address), this.#p.agora())
      .filter((facto) => this.podeFazer(channel, this.#p.eu(), facto.payload))
      .map(({ payload }) => {
        const { autoria: _author, ...body } = payload as Record<string, unknown>
        return structuredClone(body) as unknown as Payload
      })
  }

  /** The record the ban list reads, in MLS channels and the public room alike. Order: `banEntryWins`. */
  guardarBanimento(channel: string, subject: string, ban: { banned: boolean; at: number; seq?: number; ef?: number; order?: number; signed?: StoredPayload }, por: string): void {
    const vault = this.#p.vault()
    if (!vault.unlocked) return
    const canal = (vault.contents.banimentos ??= {})[channel] ?? {}
    const actual = canal[subject]
    if ((actual?.at === ban.at && actual.banned === ban.banned && ban.seq === undefined) || !banEntryWins(actual, ban, this.#p.relogio())) {
      // Our own act coming back signed: kept, so a newcomer can get it.
      if (actual && !actual.signed && ban.signed && actual.por === por && actual.at === ban.at && actual.banned === ban.banned) {
        actual.signed = ban.signed
        this.#p.gravar()
      }
      return
    }
    const { signed, ef, order } = ban
    canal[subject] = { banned: ban.banned, at: ban.at, por, ...(ban.seq !== undefined ? { seq: ban.seq } : {}), ...(ef !== undefined ? { ef } : {}), ...(order !== undefined ? { order } : {}), ...(signed ? { signed } : {}) }
    vault.contents.banimentos[channel] = canal
    this.#p.gravar()
    this.#p.membrosMudaram(channel)
  }

  /** The bans of this channel, newest first. Lifted bans are not listed. */
  bansOf(channel: string): { address: string; at: number; by: string }[] {
    const vault = this.#p.vault()
    if (!vault.unlocked) return []
    return Object.entries(vault.contents.banimentos?.[channel] ?? {})
      .filter(([, estado]) => estado.banned)
      .map(([address, estado]) => ({ address, at: estado.at, by: estado.por }))
      .sort((a, b) => b.at - a.at)
  }

  /** Whether this account is banned from this MLS channel, as this device knows it. */
  banido(channel: string, address: string): boolean {
    const vault = this.#p.vault()
    return vault.unlocked && vault.contents.banimentos?.[channel]?.[address]?.banned === true
  }

  /** Whether this account may ban `address` in this MLS community (A-015). */
  podeBanir(channel: string, address: string): boolean {
    if (!this.#p.grupoDe(channel) || !this.#p.vault().unlocked || !this.#p.comunidade(channel)) return false
    return podeBanirEm(this.#p.estado(channel), this.#p.eu(), address)
  }

  /**
   * Ban someone from this MLS community, or lift the ban (A-015). The ban
   * travels on `role.assign` with the subject's roles unchanged and
   * `assignedAt: 0`, so no client reads a role change; then this device removes
   * the subject's leaves.
   */
  async banir(channel: string, address: string, banned: boolean): Promise<void> {
    if (!this.podeBanir(channel, address)) throw new Error("you may not ban this person here", { cause: { channel } })
    const ban = { banned, at: this.#p.agora() }
    // Held here first: our own copy may not come back through the record path before the removal reads it.
    this.aoBanimento(channel, this.#p.eu(), address, ban)
    await this.#p.enviar(channel, { t: "role.assign", subject: address, roles: this.#p.cargosDe(channel, address), assignedAt: 0, ban })
    if (banned) await this.tirarBanidos(channel)
    this.#p.membrosMudaram(channel)
  }

  /**
   * Remove the leaves of banned accounts that are in the group, when this device
   * may ban them. Runs when the group grows: an altered client, or one that never
   * heard the ban, admitted someone who is banned (A-015).
   */
  async tirarBanidos(channel: string): Promise<void> {
    const grupo = this.#p.grupoDe(channel)
    const vault = this.#p.vault()
    if (!grupo || !vault.unlocked) return
    const banidos = Object.entries(vault.contents.banimentos?.[channel] ?? {})
      .filter(([, estado]) => estado.banned)
      .map(([address]) => address)
    if (banidos.length === 0) return
    const estado = this.#p.estado(channel)
    const eu = this.#p.eu()
    const alvos = banidos.filter((address) => podeBanirEm(estado, eu, address) && leavesOf(grupo.state.ratchetTree, address as UserAddress).length > 0)
    if (alvos.length === 0) return
    const commitou = await this.#p.commitar(channel, async (atual) => {
      const folhas = alvos.flatMap((address) => leavesOf(atual.state.ratchetTree, address as UserAddress))
      if (folhas.length === 0) return null
      const removal = await removeMembers(atual, folhas)
      return { commit: umSoCommit(removal.commits), session: removal.session }
    })
    if (commitou) this.#p.anunciarEpoca(channel)
  }

  // ------------------------------------------------------------------ roles

  /**
   * Whether this account may give (`ter`) or take away one role from `subject`,
   * for the Members tab: the same rule `assignRoles` holds (only roles below
   * one's own, never over the founder, never above oneself).
   */
  podeDarCargo(channel: string, subject: string, role: string, ter: boolean): boolean {
    if (!this.#p.vault().unlocked || !this.#p.comunidade(channel)) return false
    const actuais = this.#p.cargosDe(channel, subject)
    if (actuais.includes(role) === ter) return false
    const depois = ter ? [...actuais, role] : actuais.filter((id) => id !== role)
    return this.#p.podeAtribuir(channel, subject, depois)
  }

  // --------------------------------------------------------------- the timeout

  /**
   * A timeout, or its lifting, heard in an MLS community. It counts when its
   * author may time out the subject now (`podeSilenciarEm`) and it is newer
   * than the one held. From then on this device drops what the subject writes
   * here while it holds (`recusaNaChegada`).
   */
  aoSilencio(channel: string, por: string, subject: string, mute: { until: number; at: number }, acto: ActoDeModeracao = {}): boolean {
    const vault = this.#p.vault()
    if (!vault.unlocked || !this.#p.comunidade(channel)) return true
    if (!podeSilenciarEm(this.#p.estado(channel), por, subject)) return false
    // A timeout longer than the limit is cut to it: a changed app cannot silence someone for ever.
    // From when it counts, not from a date in the future (`actStamps.ts`).
    const ate = Math.min(mute.until, (acto.ef ?? mute.at) + MUTE_MAX_MS)
    const canal = (vault.contents.silenciados ??= {})[channel] ?? {}
    const actual = canal[subject]
    if (actual && ((actual.at === mute.at && actual.ate === ate) || !laterAct(actual, { at: mute.at, ...acto }, this.#p.relogio()))) {
      if (!actual.signed && acto.signed && actual.por === por && actual.at === mute.at && actual.ate === ate) {
        actual.signed = structuredClone(acto.signed) as unknown as StoredPayload
        this.#p.gravar()
      }
      return true
    }
    canal[subject] = { ate, at: mute.at, por, ...doActo(acto) }
    vault.contents.silenciados[channel] = canal
    this.#p.gravar()
    this.#p.membrosMudaram(channel)
    return true
  }

  /**
   * The timeout held for this account, if it holds. One stored before 1.4.20 with a
   * date past the bound does not: it could never be lifted (P-3).
   */
  #silencio(channel: string, address: string): { ate: number; at: number; por: string } | undefined {
    const silencio = this.#p.vault().contents.silenciados?.[channel]?.[address]
    return silencio && competingStamp(silencio, this.#p.relogio()) === FILL_ONLY_STAMP ? undefined : silencio
  }

  /** Until when this account is timed out here, or null. */
  silenciadoAte(channel: string, address: string): number | null {
    const vault = this.#p.vault()
    if (!vault.unlocked) return null
    const silencio = this.#silencio(channel, address)
    return silenciadoEm(silencio, this.#p.agora()) ? (silencio?.ate ?? null) : null
  }

  /** The people timed out here now, the one that ends first on top. */
  silenciados(channel: string): Silenciado[] {
    const vault = this.#p.vault()
    if (!vault.unlocked) return []
    const agora = this.#p.agora()
    return Object.entries(vault.contents.silenciados?.[channel] ?? {})
      .filter(([address]) => silenciadoEm(this.#silencio(channel, address), agora))
      .map(([address, silencio]) => ({ address, ate: silencio.ate, por: silencio.por, at: silencio.at }))
      .sort((a, b) => a.ate - b.ate)
  }

  /** Whether this account may time out `address` here. */
  podeSilenciar(channel: string, address: string): boolean {
    if (!this.#p.vault().unlocked || !this.#p.comunidade(channel) || !this.#p.membro(channel)) return false
    return podeSilenciarEm(this.#p.estado(channel), this.#p.eu(), address)
  }

  /** Whether this account may time out anyone here: the Moderation tab shows the list. */
  geresSilencios(channel: string): boolean {
    if (!this.#p.vault().unlocked || !this.#p.comunidade(channel) || !this.#p.membro(channel)) return false
    if (this.#p.estado(channel).fundador === null) return false
    return this.#p.poderesEm(channel, this.#p.eu()).includes("silenciar")
  }

  /**
   * Time out `address` here until `ate` (ms since epoch), or lift the timeout
   * (`null`). Rides on `role.assign` like the ban: the subject's roles as they
   * are, `assignedAt: 0`.
   */
  async silenciar(channel: string, address: string, ate: number | null): Promise<void> {
    if (!this.podeSilenciar(channel, address)) throw new Error(ERRO_NAO_PODE_SILENCIAR, { cause: { channel } })
    const at = this.#p.agora()
    if (ate !== null && !(Number.isSafeInteger(ate) && ate > at && ate - at <= MUTE_MAX_MS)) {
      throw new Error(ERRO_DURACAO_DO_SILENCIO, { cause: { channel } })
    }
    const mute = { until: ate ?? 0, at }
    this.aoSilencio(channel, this.#p.eu(), address, mute)
    await this.#p.enviar(channel, { t: "role.assign", subject: address, roles: this.#p.cargosDe(channel, address), assignedAt: 0, mute })
  }

  // ----------------------------------------------------------------- slow mode

  /** Slow mode heard in a `channel.meta`: from someone with `gerirsalas` in the room, newest stamp wins. */
  aoModoLento(channel: string, por: string, room: string, segundos: number, at: number, acto: ActoDeModeracao = {}): boolean {
    const vault = this.#p.vault()
    if (!vault.unlocked || !this.#p.comunidade(channel) || !modoLentoValido(segundos)) return true
    if (this.#p.estado(channel).fundador === null) return false
    if (!this.#p.poderesEm(channel, por, room).includes("gerirsalas")) return false
    const canal = (vault.contents.modoLento ??= {})[channel] ?? {}
    const guardado = canal[room]
    if (guardado !== undefined && ((guardado.at === at && guardado.segundos === segundos) || !laterAct(guardado, { at, ...acto }, this.#p.relogio()))) return true
    canal[room] = { segundos, at, por, ...doActo(acto) }
    vault.contents.modoLento[channel] = canal
    this.#p.gravar()
    this.#p.membrosMudaram(channel)
    return true
  }

  /** The seconds between two messages of one person in this room. 0: off. */
  modoLento(channel: string, room: string): number {
    const vault = this.#p.vault()
    if (!vault.unlocked) return 0
    return vault.contents.modoLento?.[channel]?.[room]?.segundos ?? 0
  }

  /** Whether this account may change slow mode in this room (`gerirsalas` there). */
  podeModoLento(channel: string, room: string): boolean {
    if (!this.#p.vault().unlocked || !this.#p.comunidade(channel) || !this.#p.membro(channel)) return false
    if (this.#p.estado(channel).fundador === null) return false
    return this.#p.poderesEm(channel, this.#p.eu(), room).includes("gerirsalas")
  }

  async definirModoLento(channel: string, room: string, segundos: number): Promise<void> {
    if (!this.podeModoLento(channel, room)) throw new Error(ERRO_NAO_PODE_MODO_LENTO, { cause: { channel } })
    if (!modoLentoValido(segundos)) throw new Error(ERRO_NAO_PODE_MODO_LENTO, { cause: { channel } })
    await this.#p.publicarModoLento(channel, room, segundos)
  }

  /** Who is not held by slow mode in this room: whoever may manage the room or time people out. */
  #isentoDoModoLento(channel: string, address: string, room: string): boolean {
    const poderes = this.#p.poderesEm(channel, address, room)
    return poderes.includes("gerirsalas") || poderes.includes("silenciar")
  }

  /** The time of the last message of `autor` this device kept in the room: memory first, then the vault. */
  #ultima(channel: string, room: string, autor: string): number | undefined {
    const chave = `${channel}\u0000${room}\u0000${autor}`
    if (this.#ultimas.has(chave)) return this.#ultimas.get(chave)
    const vault = this.#p.vault()
    let ultima: number | undefined
    for (const entrada of entradasDoCanal(vault.contents, channel)) {
      const payload = entrada.payload as { t: string; room?: unknown } & Record<string, unknown>
      if (entrada.sender !== autor || !mensagemPrecisaDeEscrita(payload)) continue
      if ((typeof payload.room === "string" ? payload.room : DEFAULT_ROOM.room) !== room) continue
      if (ultima === undefined || entrada.at > ultima) ultima = entrada.at
    }
    if (ultima !== undefined) this.#ultimas.set(chave, ultima)
    return ultima
  }

  // ---------------------------------------------------------- the two hooks

  /** The author, for the rule on system acts (`mensagemPrecisaDeEscrita`). */
  #author(channel: string, address: string): { address: string; moderates: boolean } {
    return { address, moderates: this.#p.poderesEm(channel, address, DEFAULT_ROOM.room).includes("moderar") }
  }

  /**
   * Whether a received event breaks a timeout or slow mode, and so is dropped:
   * not stored, not shown. Judged once, at arrival, in server order, against
   * what this device holds at that point, like the read-only rule. `minuto` is
   * the server minute of the event; a report has none and is judged by this
   * device's clock.
   */
  recusaNaChegada(channel: string, autor: string, payload: Payload, minuto?: number): boolean {
    const vault = this.#p.vault()
    // The common case first, and free: no timeout and no slow mode here. Runs for every event of a catch-up.
    if (!vault.unlocked || (vault.contents.silenciados?.[channel] === undefined && vault.contents.modoLento?.[channel] === undefined)) return false
    if (!this.#p.comunidade(channel)) return false
    const corpo = payload as { t: string } & Readonly<Record<string, unknown>>
    const agora = this.#p.agora()
    const author = this.#author(channel, autor)
    if (silencioRecusa(corpo, author) && silenciadoEm(this.#silencio(channel, autor), instanteDoSilencio(minuto, agora))) {
      this.#p.descartado(channel, `${channel}: ${payload.t} de ${autor}, silenciado, descartado`, "muted-dropped")
      return true
    }
    if (!mensagemPrecisaDeEscrita(corpo, author)) return false
    const room = typeof corpo["room"] === "string" ? (corpo["room"] as string) : DEFAULT_ROOM.room
    const segundos = this.modoLento(channel, room)
    if (segundos <= 0 || this.#isentoDoModoLento(channel, autor, room)) return false
    const sentAt = typeof corpo["sentAt"] === "number" ? (corpo["sentAt"] as number) : agora
    const instante = instanteDoModoLento(sentAt, minuto, agora)
    if (lentoDemais(this.#ultima(channel, room, autor), instante, segundos)) {
      this.#p.descartado(channel, `${channel}: mensagem de ${autor} cedo demais no modo lento, descartada`, "slow-mode-dropped")
      return true
    }
    this.#ultimas.set(`${channel}\u0000${room}\u0000${autor}`, instante)
    return false
  }

  /** The error `send` throws for this payload, or null. This app never writes across its own rules. */
  recusaNoEnvio(channel: string, payload: Payload): string | null {
    const vault = this.#p.vault()
    if (!vault.unlocked || (vault.contents.silenciados?.[channel] === undefined && vault.contents.modoLento?.[channel] === undefined)) return null
    if (!this.#p.comunidade(channel)) return null
    const corpo = payload as { t: string } & Readonly<Record<string, unknown>>
    const eu = this.#p.eu()
    if (silencioRecusa(corpo) && this.silenciadoAte(channel, eu) !== null) return ERRO_SILENCIADO
    if (!mensagemPrecisaDeEscrita(corpo)) return null
    const room = typeof corpo["room"] === "string" ? (corpo["room"] as string) : DEFAULT_ROOM.room
    const segundos = this.modoLento(channel, room)
    if (segundos <= 0 || this.#isentoDoModoLento(channel, eu, room)) return null
    return lentoDemais(this.#ultima(channel, room, eu), this.#p.agora(), segundos) ? ERRO_MODO_LENTO : null
  }

  /**
   * When this device may write again in this room under slow mode (ms since
   * epoch), or null when it may now. For the composer's countdown.
   */
  proximaMensagem(channel: string, room: string): number | null {
    if (!this.#p.vault().unlocked || !this.#p.comunidade(channel)) return null
    const segundos = this.modoLento(channel, room)
    const eu = this.#p.eu()
    if (segundos <= 0 || this.#isentoDoModoLento(channel, eu, room)) return null
    const ultima = this.#ultima(channel, room, eu)
    if (ultima === undefined) return null
    const proxima = ultima + segundos * 1000
    return proxima > this.#p.agora() ? proxima : null
  }

  /** Our own message went out: slow mode counts from it. */
  enviada(channel: string, payload: Payload): void {
    const corpo = payload as { t: string } & Readonly<Record<string, unknown>>
    if (!mensagemPrecisaDeEscrita(corpo) || !this.#p.vault().unlocked || this.#p.vault().contents.modoLento?.[channel] === undefined) return
    const room = typeof corpo["room"] === "string" ? (corpo["room"] as string) : DEFAULT_ROOM.room
    this.#ultimas.set(`${channel}\u0000${room}\u0000${this.#p.eu()}`, this.#p.agora())
  }

  // ---------------------------------------------------------- "Joined" dates

  /**
   * Note who is in this community at `em`: an account not seen before gets
   * `em`. Called on every change of the group, ours and theirs.
   *
   * A community this device has no record of yet (just founded or joined, or
   * held from before 1.4.11) is seeded: the founder at the founding time, this
   * account at the time of its first place here, both when known; everyone
   * else "before" (`antes`), because this device does not know when they
   * joined, only that they were there. A founder's device seeds at the
   * founding, alone, so everyone after gets the time they arrived.
   *
   * No write of its own: the dates ride on the next vault write. A write per
   * group change cost a heavy account's cold start 55 MB (A-098), and a date
   * lost to a crash only reads "before" next time.
   */
  notarMembros(channel: string, membros: readonly string[], em: number): void {
    const vault = this.#p.vault()
    if (!vault.unlocked) return
    // Cheap on purpose: this runs on every group change, a cold start included (A-098).
    // A community has a founder record; a direct, a feed and the account channel do not.
    const { fundador, fundacao, lugar } = this.#p.desde(channel)
    if (fundador === undefined) return
    const todos = (vault.contents.membrosDesde ??= {})
    const canal = todos[channel]
    if (canal === undefined) {
      const eu = this.#p.eu()
      const registo: Record<string, { em: number; antes?: true }> = {}
      for (const address of membros) {
        if (address === fundador && fundacao !== undefined) registo[address] = { em: Math.min(fundacao, em) }
        else if (address === eu) registo[address] = { em: lugar !== undefined ? Math.min(lugar, em) : em }
        else registo[address] = { em, antes: true }
      }
      todos[channel] = registo
      return
    }
    for (const address of membros) if (canal[address] === undefined) canal[address] = { em }
  }

  /** When this device first saw `address` here; `antes` when it was already there at the first look. */
  entrouEm(channel: string, address: string): { em: number; antes: boolean } | null {
    const vault = this.#p.vault()
    if (!vault.unlocked || !this.#p.comunidade(channel)) return null
    if (vault.contents.membrosDesde?.[channel] === undefined) this.notarMembros(channel, this.#p.membrosDe(channel), this.#p.agora())
    const registo = vault.contents.membrosDesde?.[channel]?.[address]
    return registo ? { em: registo.em, antes: registo.antes === true } : null
  }
}
