import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { fromBase64 } from "@enclave/protocol"
import { chaveDoEvento } from "./dobras.js"
import { abrirRegisto, selarRegisto } from "./grupos/armazemDeGrupos.js"
import { DIRECTA_A_ESPERA } from "./sessao/directaAEspera.js"
import { ERRO_LEITURA_DA_SALA_PUBLICA, ERRO_SALA_PUBLICA_RECUSOU } from "./salaPublica.js"
import type { Session } from "./session.js"
import { chaveConfirmada, entradasDoCanal, type VaultContents } from "./vault.js"

/**
 * The persistent outbox (1.3.42, P-01 and P-05).
 *
 * Before, a message the person typed lived in the interface's memory
 * (`useOutbox`) and, once encrypted, in the session's memory (the sends without
 * an echo). A page that iOS killed while suspended, a reload during a long
 * catch-up, or a crash lost it, and the person thought it was sent.
 *
 * Now each message is written to disk BEFORE any encryption, as one sealed
 * record per message, next to the vault and outside it (the vault is written
 * whole: a copy per message would cost a whole-vault seal on a phone). The
 * record goes when the server's echo of that message id comes back (`aoEco`).
 * After a reload the interface asks for the records (`recarregar`) and sends
 * them again, with the same id and the same `sentAt`.
 *
 * Sent once:
 *  - the session does not send a message whose id is already stored with the
 *    server's `seq` (see `#sendPayload`): the record of a message that reached the
 *    server just before the page died is dropped, not sent again;
 *  - a message that reached the server but whose echo this device never read is
 *    recognised by the channel's recovery first (the person's send waits for it,
 *    with the bounds of `ESPERA_DA_PESSOA_MS`), and then dropped the same way;
 *  - past those bounds a second copy can go out. Every receiver folds a message
 *    by author and id (`chaveDoEvento`), so it shows once.
 *
 * Plaintext is stored, not ciphertext: after a reload the group can be at a
 * later epoch, and a ciphertext of an old epoch is useless to the members. The
 * record is sealed with XChaCha20-Poly1305 under a key derived from the group
 * store's key (`gruposNoArmazem.chave`, inside the vault, never in an account
 * file), with the record's name as additional data. Without a group store
 * (an older vault before its migration, a backend without records) the outbox
 * stays in memory, as before.
 *
 * Deleting, editing and reacting (1.4.17). These acts went straight to the
 * session: applied on this device, then sent. With a dead connection and a
 * reload the act never reached anyone, and this device showed it as done. Now
 * an act is a record too (`agir`), with its own form number. It carries the id
 * and the time of the act, so the act sent again is the same event. The record
 * goes with the server's echo. What waits goes out again, oldest first, when
 * the session is online (`repetirActos`). The interface does not list acts:
 * `recarregar` returns messages only.
 *
 * Each channel is its own queue (1.4.20): a channel with no path holds only its
 * own acts. Before an act is sent again it is compared with what the channel
 * already has (`#ultrapassado`): an edit older than one this account made on
 * another device does not go out and undo it.
 */

/** The backend side: where the records live. Optional on `VaultBackend` (`caixa`). Written apart from the vault. */
export interface RegistosDaCaixa {
  /** Every record name of this account. */
  listar(): Promise<string[]>
  ler(nome: string): Promise<Uint8Array | null>
  gravar(nome: string, registo: Uint8Array): Promise<void>
  /** No record with that name: does nothing. */
  apagar(nome: string): Promise<void>
}

/** One message that waits to go out. */
export interface EntradaDaCaixa {
  /** The message id (`payload.id`). The interface makes it when the person sends. */
  id: string
  channel: string
  room?: string
  body: string
  /** The interface's `MessageExtras` (images as data URLs, links, mentions, poll, reply). Plain JSON. */
  extras?: unknown
  /** When the person sent it. The message carries it as `sentAt`, on every try. */
  at: number
}

/** What a person does to a message already said. Plain JSON. */
export type ActoDaCaixa =
  | { t: "edit"; target: string; body: string; closePoll?: true }
  | { t: "redact"; target: string }
  | { t: "reaction"; target: string; emoji: string; remove: boolean }

/** One act that waits to go out. */
export interface ActoPendente {
  /** The event id of an edit or a delete. A reaction has no id on the wire: this one names its record only. */
  id: string
  channel: string
  /** When the person did it. An edit and a delete carry it on every try. */
  at: number
  acto: ActoDaCaixa
  /**
   * A reaction only (1.4.20): the highest server `seq` this device knew in the
   * channel when the person reacted. A reaction carries no time on the wire, so
   * this is what tells a later reaction made on another device from an earlier one.
   */
  after?: number
  /**
   * With `after`: the `remove` of our own reaction that this one replaced before its
   * echo. That one may be on the server past `after`, and it is not another device.
   */
  over?: boolean
  /** The same for every one it replaced, oldest first, when they were more than one (1.4.21). */
  overs?: boolean[]
}

/**
 * Core errors that mean "it did not go out, and it can go out later". An act
 * that hits one of these waits in the outbox. Any other error is a refusal:
 * the record goes and the error goes up. The first four are the interface's
 * `SEM_LIGACAO`; the others are a tab that stopped writing, a deaf room and a
 * direct that waits for the other person.
 */
export const ACTO_ESPERA: ReadonlySet<string> = new Set([
  "no connection to the server",
  "the connection dropped",
  "could not reach the homeserver",
  "the connection was replaced",
  "this tab no longer writes",
  "the session ended",
  "this device is not receiving this channel",
  DIRECTA_A_ESPERA,
])

/** How long an act waits when the public room did not answer in time. */
const RETRY_MS = 30_000

/**
 * Whether this error means "it can go out later", and when to try again.
 * `null`: a refusal. `retryIn: null`: an event brings the next try (a
 * connection, a room that hears again, a seat in the direct). See `caixaDoAnfitriao`.
 *
 * The public room says it in its own words (1.4.20): its errors carry the
 * reason in `cause.code`. No connection, no answer in time and a rate refusal
 * wait. Everything else the room refuses is a refusal. An act that timed out may
 * be on the server already: it goes again with the same id, and readers fold it once.
 */
export function waitOf(error: unknown): { retryIn: number | null } | null {
  if (!(error instanceof Error)) return null
  if (ACTO_ESPERA.has(error.message)) return { retryIn: null }
  if (![ERRO_SALA_PUBLICA_RECUSOU, ERRO_LEITURA_DA_SALA_PUBLICA, "the server did not answer in time"].includes(error.message)) return null
  const cause = (error as { cause?: { code?: unknown; retryAfterMs?: unknown } }).cause
  if (cause?.code === "disconnected") return { retryIn: null }
  if (cause?.code === "timeout") return { retryIn: CaixaDeSaida.RETRY_MS }
  if (cause?.code !== "pub-ritmo") return null
  const asked = typeof cause.retryAfterMs === "number" ? cause.retryAfterMs : 1_000
  return { retryIn: Math.min(Math.max(asked, 1_000), 60_000) }
}

/** An act older than this is dropped: the server's retention already took its target. */
export const ACTO_VALIDADE_MS = 30 * 24 * 60 * 60 * 1000

/**
 * How an act goes out. `"guardado"`: the server stored it before this resolved
 * (the public room), so no echo will come and the record goes now.
 */
export type EnvioDeActo = (entrada: ActoPendente) => Promise<void | "guardado">

/** Resolves when the channel has read what it missed, so an act sent again is compared with what other devices did. */
export type ChannelReady = (channel: string) => Promise<void>

export interface PortaDaCaixa {
  /** Where the records live; absent: no persistence. */
  readonly registos: RegistosDaCaixa | undefined
  /** The open vault's contents, or `null` when locked. */
  conteudo(): VaultContents | null
  /** This account's address, or `null` before an identity. */
  eu(): string | null
}

const FORMA_DA_CAIXA = 2
/** Acts (1.4.17). A client up to 1.4.16 does not know this form. */
const FORMA_DOS_ACTOS = 3
/** The highest form this client reads. A record of a later form is kept, not deleted: a newer client wrote it. */
const FORMA_MAXIMA = FORMA_DOS_ACTOS
const INFO_DA_CHAVE = new TextEncoder().encode("orwell outbox records v1")
const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/

/** What a bridge answers to `outbox.guardar` when the entry is not on disk (R1-40). Not shown to the person: the interface keeps its question before closing. */
export const ERRO_DA_CAIXA_FORA_DO_DISCO = "the outbox did not reach the disk"

export function nomeDoRegistoDaCaixa(id: string): string {
  return `caixa.${id}`
}

/** The outbox key, from the group store's key. Never the same bytes as the group records' key. */
export function chaveDaCaixa(chaveDosGrupos: string): Uint8Array {
  const base = fromBase64(chaveDosGrupos)
  const chave = hkdf(sha256, base, undefined, INFO_DA_CHAVE, 32)
  base.fill(0)
  return chave
}

function eEntrada(valor: unknown): valor is EntradaDaCaixa {
  if (typeof valor !== "object" || valor === null) return false
  const e = valor as Record<string, unknown>
  return (
    typeof e["id"] === "string" &&
    ID_VALIDO.test(e["id"]) &&
    typeof e["channel"] === "string" &&
    typeof e["body"] === "string" &&
    typeof e["at"] === "number" &&
    Number.isFinite(e["at"]) &&
    (e["room"] === undefined || typeof e["room"] === "string")
  )
}

function eActo(valor: unknown): valor is ActoPendente {
  if (typeof valor !== "object" || valor === null) return false
  const e = valor as Record<string, unknown>
  if (typeof e["id"] !== "string" || !ID_VALIDO.test(e["id"]) || typeof e["channel"] !== "string") return false
  if (typeof e["at"] !== "number" || !Number.isFinite(e["at"])) return false
  const a = e["acto"] as Record<string, unknown> | null | undefined
  if (typeof a !== "object" || a === null || typeof a["target"] !== "string") return false
  if (e["after"] !== undefined && typeof e["after"] !== "number") return false
  if (e["over"] !== undefined && typeof e["over"] !== "boolean") return false
  if (e["overs"] !== undefined && !(Array.isArray(e["overs"]) && e["overs"].every((x) => typeof x === "boolean"))) return false
  if (a["t"] === "redact") return true
  if (a["t"] === "edit") return typeof a["body"] === "string" && (a["closePoll"] === undefined || a["closePoll"] === true)
  if (a["t"] === "reaction") return typeof a["emoji"] === "string" && typeof a["remove"] === "boolean"
  return false
}

/** How many replaced taps a reaction remembers. */
const OVERS_MAX = 64

/** What this device did with the same reaction before this act, oldest first. A record before 1.4.21 knows the last one only. */
function ownOvers(entrada: ActoPendente): boolean[] {
  return entrada.overs ?? (entrada.over === undefined ? [] : [entrada.over])
}

/** Whether what the server has, in order, can be these taps alone. A tap may be missing, or be there twice (a resend). */
function areOurs(later: boolean[], taps: boolean[]): boolean {
  let at = 0
  for (const remove of later) {
    while (at < taps.length && taps[at] !== remove) at++
    if (at === taps.length) return false
  }
  return true
}

/** Whether `older`, sent after `newer` in the same channel, would undo it. See `agir`. */
function replaces(newer: ActoDaCaixa, older: ActoDaCaixa): boolean {
  if (newer.target !== older.target) return false
  if (older.t === "reaction") return newer.t === "reaction" && newer.emoji === older.emoji
  if (older.t !== "edit" || older.closePoll) return false
  return newer.t === "redact" || (newer.t === "edit" && !newer.closePoll)
}

export class CaixaDeSaida {
  /** The most records an account keeps. Past it a message stays in memory only, as before 1.3.42. */
  static MAXIMO = 1_000

  readonly #porta: PortaDaCaixa
  /** The entries this session knows: written now, or read by `recarregar`. */
  readonly #conhecidas = new Map<string, EntradaDaCaixa>()
  /** Record writes in flight, by id: a delete waits for the write it follows. */
  readonly #aGravar = new Map<string, Promise<boolean>>()
  /** Ids whose echo came while their write was in flight: deleted when it lands. */
  readonly #ecoados = new Set<string>()
  /** The acts this session knows (1.4.17): written now, or read by `repetirActos`. Never mixed with the messages. */
  readonly #actos = new Map<string, ActoPendente>()
  /** How an act goes out: the session's edit, delete or reaction. Set by the host (`caixaDoAnfitriao`). */
  #envioDeActos: EnvioDeActo | null = null
  /** The acts on disk were read once in this session. */
  #actosLidos = false
  /**
   * Acts whose frame left on this connection and that wait for the echo. A
   * replay does not send them again: the `channels` event fires more than once
   * per connection, and the echo takes a moment. Cleared when the connection
   * drops (`ligacaoCaiu`): then the frame may be lost, and the act goes again.
   */
  readonly #aVoar = new Set<string>()
  /** The replay running in each channel. `again`: a call came during it, and asks for one more pass. */
  readonly #replays = new Map<string, { run: Promise<void>; again: boolean }>()
  /** The next try of the acts that no event brings back (`waitOf`). */
  #retry: { timer: ReturnType<typeof setTimeout>; at: number } | null = null
  /** The try in progress of each act: a newer act on the same target goes out after it, never before. */
  readonly #sending = new Map<string, Promise<unknown>>()
  /** The acts whose record is on this disk. One that waits and is not here (full disk, past `MAXIMO`) is lost if the app closes (A-9). */
  readonly #onDisk = new Set<string>()
  #unsavedHandlers = new Set<(count: number) => void>()
  #unsavedSaid = 0
  #channelReady: ChannelReady | null = null

  /** See `waitOf`. Static for tests to shorten it. */
  static RETRY_MS = RETRY_MS

  constructor(porta: PortaDaCaixa) {
    this.#porta = porta
  }

  /** Messages survive a reload on this device now (an open vault with a group store, on a backend with records). */
  duravel(): boolean {
    return this.#chave() !== null
  }

  /**
   * The entry for a send: the known one with this id (a message sent again after
   * a reload keeps its `at`), or a new one. A missing or malformed id gets a new one.
   */
  entrada(channel: string, body: string, room: string | undefined, extras: unknown, id?: string, at?: number): EntradaDaCaixa {
    const conhecida = id !== undefined ? this.#conhecidas.get(id) : undefined
    if (conhecida && conhecida.channel === channel && conhecida.body === body) return conhecida
    return {
      id: id !== undefined && ID_VALIDO.test(id) ? id : crypto.randomUUID(),
      channel,
      ...(room ? { room } : {}),
      body,
      ...(extras !== undefined ? { extras } : {}),
      at: at !== undefined && Number.isFinite(at) ? at : Date.now(),
    }
  }

  /**
   * Write the entry to disk, before anything is encrypted. `true` when it is
   * on disk. Never throws: a full disk or a sealed tab leaves the message in
   * memory, as before 1.3.42, and the send goes on.
   */
  async por(entrada: EntradaDaCaixa): Promise<boolean> {
    this.#conhecidas.set(entrada.id, entrada)
    const registos = this.#porta.registos
    const chave = this.#chave()
    if (!registos || !chave) return false
    if (!this.#aGravar.has(entrada.id) && this.#conhecidas.size > CaixaDeSaida.MAXIMO) {
      chave.fill(0)
      return false
    }
    const nome = nomeDoRegistoDaCaixa(entrada.id)
    const registo = selarRegisto(chave, nome, FORMA_DA_CAIXA, new TextEncoder().encode(JSON.stringify(entrada)))
    chave.fill(0)
    const escrita = registos.gravar(nome, registo).then(
      () => true,
      () => false,
    )
    this.#aGravar.set(entrada.id, escrita)
    const feito = await escrita
    if (this.#aGravar.get(entrada.id) === escrita) this.#aGravar.delete(entrada.id)
    // The echo came while the write was in flight: the record goes now.
    if (this.#ecoados.delete(entrada.id)) await this.apagar(entrada.id)
    return feito
  }

  /**
   * A person's send, through the outbox: on disk first, then `envio` (the
   * session's send), then the record goes if the server already has it. The
   * echo (`aoEco`) deletes it otherwise. An error of `envio` goes up; the record
   * stays for the next try or until the person discards it.
   */
  async enviar(
    channel: string,
    body: string,
    room: string | undefined,
    extras: unknown,
    id: string | undefined,
    envio: (entrada: EntradaDaCaixa) => Promise<void>,
  ): Promise<void> {
    const entrada = this.entrada(channel, body, room, extras, id)
    await this.por(entrada)
    await envio(entrada)
    this.aposEnvio(entrada)
  }

  /** The server's echo of our message `id`, or of our edit or delete `id`: the record goes. */
  aoEco(id: string): void {
    if (this.#actos.has(id)) {
      void this.#apagarActo(id)
      return
    }
    if (!this.#conhecidas.has(id)) return
    if (this.#aGravar.has(id)) {
      this.#ecoados.add(id)
      return
    }
    void this.apagar(id)
  }

  /** After a send resolved: the record goes if the message is already stored with the server's `seq`. */
  aposEnvio(entrada: EntradaDaCaixa): void {
    if (this.confirmada(entrada.channel, entrada.id)) this.aoEco(entrada.id)
  }

  /** The person discarded the message, or it went out: the record goes. */
  async apagar(id: string): Promise<void> {
    this.#conhecidas.delete(id)
    const registos = this.#porta.registos
    if (!registos || !ID_VALIDO.test(id)) return
    await this.#aGravar.get(id)
    await registos.apagar(nomeDoRegistoDaCaixa(id)).catch(() => {})
  }

  /** Our message `id` in this channel is stored with the server's `seq`. `t`: an edit or a delete instead. */
  confirmada(channel: string, id: string, t: "message" | "edit" | "redact" = "message"): boolean {
    const conteudo = this.#porta.conteudo()
    const eu = this.#porta.eu()
    if (!conteudo || !eu) return false
    const chave = chaveDoEvento({ sender: eu, payload: { t, id } as never })
    return chave !== null && chaveConfirmada(conteudo, channel, chave)
  }

  /** The host says how an act goes out. See `caixaDoAnfitriao`. */
  ligarActos(envio: EnvioDeActo, channelReady?: ChannelReady): void {
    this.#envioDeActos = envio
    this.#channelReady = channelReady ?? null
  }

  /** How many acts wait only in memory, now and at every change. The interface asks before it closes while there is one. */
  onUnsavedActs(handler: (count: number) => void): () => void {
    this.#unsavedHandlers.add(handler)
    if (this.#unsavedSaid > 0) handler(this.#unsavedSaid)
    return () => void this.#unsavedHandlers.delete(handler)
  }

  #sayUnsaved(): void {
    const count = [...this.#actos.keys()].filter((id) => !this.#onDisk.has(id) && !this.#aVoar.has(id) && !this.#sending.has(id)).length
    if (count === this.#unsavedSaid) return
    this.#unsavedSaid = count
    for (const handler of [...this.#unsavedHandlers]) handler(count)
  }

  /**
   * A person's delete, edit or reaction, through the outbox (1.4.17): on disk
   * first, then the session's send.
   *
   *  - `"saiu"`: the frame left. The record stays until the server's echo.
   *  - `"espera"`: there is no path now (`ACTO_ESPERA`). The record stays and
   *    the act goes out when the session is online again. Not an error.
   *  - any other error is a refusal (not the author, a bad emoji): the record
   *    goes and the error goes up.
   *
   * A newer act replaces the one that waits when the older would undo it if it
   * went out later: a reaction on the same message with the same emoji, and an
   * edit of the same message (A-3). A delete replaces the edits of its message.
   * An older act that is going out right now goes first.
   */
  async agir(channel: string, acto: ActoDaCaixa): Promise<"saiu" | "espera"> {
    const envio = this.#envioDeActos
    if (!envio) throw new Error("the outbox has no way to send acts")
    // The acts of an earlier start count too: one still unread on the disk would go out after this one.
    await this.#lerActos().catch(() => {})
    const replaced = [...this.#actos.values()].filter((outra) => outra.channel === channel && replaces(acto, outra.acto))
    const overs = replaced.flatMap((outra) => (outra.acto.t === "reaction" ? [...ownOvers(outra), outra.acto.remove] : [])).slice(-OVERS_MAX)
    const entrada: ActoPendente = {
      id: crypto.randomUUID(),
      channel,
      at: Date.now(),
      acto,
      ...(acto.t === "reaction" ? { after: this.#lastSeqOf(channel, acto), ...(overs.length > 0 ? { over: overs.at(-1) as boolean } : {}), ...(overs.length > 1 ? { overs } : {}) } : {}),
    }
    // The new act is on disk before the old one leaves it: a crash between the two sends both, in order.
    await this.#porActo(entrada)
    for (const outra of replaced) {
      await this.#apagarActo(outra.id)
      await this.#sending.get(outra.id)?.catch(() => {})
    }
    return this.#enviarActo(entrada, envio)
  }

  /** The server's echo of our reaction: its record goes. */
  aoEcoDaReaccao(channel: string, target: string, emoji: string, remove: boolean): void {
    for (const entrada of [...this.#actos.values()]) {
      const a = entrada.acto
      if (entrada.channel === channel && a.t === "reaction" && a.target === target && a.emoji === emoji && a.remove === remove) {
        void this.#apagarActo(entrada.id)
      }
    }
  }

  /** Whether the outbox keeps the act this payload carries. See `Session.heldByOutbox`. */
  holds(channel: string, payload: { t: string }): boolean {
    const p = payload as Record<string, unknown>
    if (typeof p["id"] === "string") return this.#actos.has(p["id"])
    return [...this.#actos.values()].some(
      ({ channel: where, acto }) =>
        where === channel && p["t"] === "reaction" && acto.t === "reaction" && acto.target === p["target"] && acto.emoji === p["emoji"] && acto.remove === (p["remove"] === true),
    )
  }

  /** The connection dropped: what left on it may be lost, so every act that waits is tried again on the next one. */
  ligacaoCaiu(): void {
    this.#aVoar.clear()
    this.#cancelRetry()
    this.#sayUnsaved()
  }

  /** Try the waiting acts again in `ms`, or sooner if a try is already set sooner. */
  #retryIn(ms: number): void {
    const at = Date.now() + ms
    if (this.#retry && this.#retry.at <= at) return
    this.#cancelRetry()
    const timer = setTimeout(() => {
      this.#retry = null
      void this.repetirActos()
    }, ms)
    // In Node the timer alone does not keep the process open.
    ;(timer as { unref?: () => void }).unref?.()
    this.#retry = { timer, at }
  }

  #cancelRetry(): void {
    if (this.#retry) clearTimeout(this.#retry.timer)
    this.#retry = null
  }

  /** The acts that wait, oldest first. For tests and for the page's "leave?" question. */
  actosPendentes(): ActoPendente[] {
    return [...this.#actos.values()].sort((a, b) => a.at - b.at)
  }

  /**
   * Send again every act that waits: after a start (the records on disk are
   * read once), each time the session is online again, and after a wait that is
   * not about the connection. Oldest first in each channel, and a channel stops
   * at its first act with no path, so its order holds. The other channels go on
   * (A-1). Never throws.
   */
  async repetirActos(): Promise<void> {
    const envio = this.#envioDeActos
    if (!envio) return
    await this.#lerActos().catch(() => {})
    const channels = new Set([...this.#actos.values()].map((entrada) => entrada.channel))
    await Promise.all([...channels].map((channel) => this.#replayChannel(channel, envio)))
  }

  #replayChannel(channel: string, envio: EnvioDeActo): Promise<void> {
    const running = this.#replays.get(channel)
    if (running) {
      running.again = true
      return running.run
    }
    const state = { run: Promise.resolve(), again: false }
    this.#replays.set(channel, state)
    state.run = (async () => {
      do {
        state.again = false
        await this.#replayOnce(channel, envio).catch(() => {})
      } while (state.again)
    })().finally(() => this.#replays.delete(channel))
    return state.run
  }

  async #replayOnce(channel: string, envio: EnvioDeActo): Promise<void> {
    for (const entrada of this.actosPendentes()) {
      if (entrada.channel !== channel || !this.#actos.has(entrada.id) || this.#aVoar.has(entrada.id) || this.#sending.has(entrada.id)) continue
      if (Date.now() - entrada.at > ACTO_VALIDADE_MS) {
        await this.#apagarActo(entrada.id)
        continue
      }
      try {
        if ((await this.#enviarActo(entrada, envio, true)) === "espera") return
      } catch {
        // Refused for good (the person no longer moderates, the channel is gone): `#enviarActo` dropped the record.
      }
    }
  }

  /** The highest `seq` this device knows in the channel, counting this account's own reactions with this target and emoji. */
  #lastSeqOf(channel: string, acto: ActoDaCaixa): number {
    const contents = this.#porta.conteudo()
    if (!contents) return -1
    return Math.max(contents.lastSeq?.[channel] ?? -1, ...this.#ownActsOn(channel, acto).map((guardada) => guardada.seq))
  }

  /** This account's stored events on the act's target that the server numbered. For a reaction, the same emoji only. */
  #ownActsOn(channel: string, acto: ActoDaCaixa): { seq: number; payload: Record<string, unknown> }[] {
    const contents = this.#porta.conteudo()
    const eu = this.#porta.eu()
    if (!contents || !eu) return []
    return (entradasDoCanal(contents, channel) as unknown as { seq: number; sender: string; payload: Record<string, unknown> }[]).filter(
      ({ seq, sender, payload }) =>
        seq >= 0 && sender === eu && payload["target"] === acto.target && (acto.t !== "reaction" || (payload["t"] === "reaction" && payload["emoji"] === acto.emoji)),
    )
  }

  /**
   * This account did something later on the same target, on another device, and
   * the server has it: sent now, this act would undo it.
   *  - an edit: a newer edit of the message, or its delete. An edit that closes
   *    a poll changes no text, so it neither replaces nor is replaced;
   *  - a reaction: one with the same emoji that this device did not know when
   *    the person reacted (A-10).
   */
  #overtaken(entrada: ActoPendente): boolean {
    const { acto } = entrada
    if (acto.t === "redact" || (acto.t === "edit" && acto.closePoll)) return false
    const known = this.#ownActsOn(entrada.channel, acto)
    if (acto.t === "reaction") {
      if (entrada.after === undefined) return false
      const later = known.filter(({ seq }) => seq > (entrada.after as number)).sort((a, b) => a.seq - b.seq)
      return !areOurs(later.map(({ payload }) => payload["remove"] === true), ownOvers(entrada))
    }
    return known.some(
      ({ payload }) => payload["t"] === "redact" || (payload["t"] === "edit" && payload["closePoll"] !== true && Number(payload["editedAt"]) > entrada.at),
    )
  }

  /** One try of an act. See `agir` for the three ends. `replay`: not the person's first try. */
  #enviarActo(entrada: ActoPendente, envio: EnvioDeActo, replay = false): Promise<"saiu" | "espera"> {
    const run = this.#tryAct(entrada, envio, replay).finally(() => {
      this.#sending.delete(entrada.id)
      this.#sayUnsaved()
    })
    this.#sending.set(entrada.id, run)
    return run
  }

  async #tryAct(entrada: ActoPendente, envio: EnvioDeActo, replay: boolean): Promise<"saiu" | "espera"> {
    const { acto } = entrada
    const waits = (erro: unknown): boolean => {
      const wait = waitOf(erro)
      if (wait !== null && wait.retryIn !== null && this.#actos.has(entrada.id)) this.#retryIn(wait.retryIn)
      return wait !== null
    }
    if (replay && this.#channelReady) {
      // What other devices did meanwhile is read first. An error that is not a wait is left for the send to meet.
      try {
        await this.#channelReady(entrada.channel)
      } catch (erro) {
        if (waits(erro)) return "espera"
      }
      // A newer act replaced this one during the wait.
      if (!this.#actos.has(entrada.id)) return "saiu"
    }
    if (replay && this.#overtaken(entrada)) {
      await this.#apagarActo(entrada.id)
      return "saiu"
    }
    // An edit or a delete the server already has (its echo was lost with the page): not sent again.
    if (acto.t !== "reaction" && this.confirmada(entrada.channel, entrada.id, acto.t)) {
      await this.#apagarActo(entrada.id)
      return "saiu"
    }
    let fim: void | "guardado"
    try {
      fim = await envio(entrada)
    } catch (erro) {
      if (waits(erro)) return "espera"
      await this.#apagarActo(entrada.id)
      throw erro
    }
    // The server stored it before the send resolved (the public room), or the
    // session found it on the server while it waited for the channel's recovery.
    if (fim === "guardado" || (acto.t !== "reaction" && this.confirmada(entrada.channel, entrada.id, acto.t))) {
      await this.#apagarActo(entrada.id)
    } else if (this.#actos.has(entrada.id)) this.#aVoar.add(entrada.id)
    return "saiu"
  }

  /** Write an act to disk. Never throws: without a disk the act lives in memory for this session. */
  async #porActo(entrada: ActoPendente): Promise<boolean> {
    this.#actos.set(entrada.id, entrada)
    const registos = this.#porta.registos
    const chave = this.#chave()
    if (!registos || !chave) return false
    if (this.#actos.size + this.#conhecidas.size > CaixaDeSaida.MAXIMO) {
      chave.fill(0)
      return false
    }
    const nome = nomeDoRegistoDaCaixa(entrada.id)
    const registo = selarRegisto(chave, nome, FORMA_DOS_ACTOS, new TextEncoder().encode(JSON.stringify(entrada)))
    chave.fill(0)
    const escrita = registos.gravar(nome, registo).then(
      () => true,
      () => false,
    )
    this.#aGravar.set(entrada.id, escrita)
    const feito = await escrita
    if (feito && this.#actos.has(entrada.id)) this.#onDisk.add(entrada.id)
    if (this.#aGravar.get(entrada.id) === escrita) this.#aGravar.delete(entrada.id)
    return feito
  }

  async #apagarActo(id: string): Promise<void> {
    this.#actos.delete(id)
    this.#aVoar.delete(id)
    this.#onDisk.delete(id)
    this.#sayUnsaved()
    const registos = this.#porta.registos
    if (!registos || !ID_VALIDO.test(id)) return
    await this.#aGravar.get(id)
    await registos.apagar(nomeDoRegistoDaCaixa(id)).catch(() => {})
  }

  /** The acts on disk, once per session. A record that does not open is deleted; a later form is kept. */
  #lerActos(): Promise<void> {
    if (this.#actosLidos) return Promise.resolve()
    // One read at a time: a second one could bring back an act that went out and was deleted meanwhile.
    this.#reading ??= this.#readActs().finally(() => {
      this.#reading = null
    })
    return this.#reading
  }
  #reading: Promise<void> | null = null

  async #readActs(): Promise<void> {
    const registos = this.#porta.registos
    const chave = this.#chave()
    if (!registos || !chave) return
    try {
      for (const nome of await registos.listar()) {
        if (!nome.startsWith("caixa.")) continue
        const id = nome.slice("caixa.".length)
        if (this.#actos.has(id) || this.#conhecidas.has(id)) continue
        const lido = await registos.ler(nome).catch(() => null)
        if (!lido) continue
        try {
          const { forma, bytes } = abrirRegisto(chave, nome, lido)
          if (forma !== FORMA_DOS_ACTOS) continue
          const entrada = JSON.parse(new TextDecoder().decode(bytes)) as unknown
          if (eActo(entrada) && entrada.id === id) {
            this.#actos.set(id, entrada)
            this.#onDisk.add(id)
          }
          else await registos.apagar(nome).catch(() => {})
        } catch {
          // Does not open: `recarregar` deletes it, as before.
        }
      }
      this.#actosLidos = true
    } finally {
      chave.fill(0)
    }
  }

  /**
   * The entries on disk, oldest first, after a start. A record that does not
   * open (another vault's, a damaged one) or whose message is already on the
   * server is deleted.
   */
  async recarregar(): Promise<EntradaDaCaixa[]> {
    const registos = this.#porta.registos
    const chave = this.#chave()
    if (!registos || !chave) return [...this.#conhecidas.values()].sort((a, b) => a.at - b.at)
    try {
      for (const nome of await registos.listar()) {
        if (!nome.startsWith("caixa.")) continue
        const id = nome.slice("caixa.".length)
        if (this.#conhecidas.has(id)) continue
        if (this.#actos.has(id)) continue
        const lido = await registos.ler(nome).catch(() => null)
        let entrada: unknown = null
        // An act (`repetirActos` reads it), or a form a newer client wrote: not a message, and not deleted (1.4.17).
        let deOutraForma = false
        try {
          if (lido) {
            const { forma, bytes } = abrirRegisto(chave, nome, lido)
            if (forma === FORMA_DA_CAIXA) entrada = JSON.parse(new TextDecoder().decode(bytes))
            else if (forma === FORMA_DOS_ACTOS || forma > FORMA_MAXIMA) deOutraForma = true
          }
        } catch {
          entrada = null
        }
        if (deOutraForma) continue
        if (!eEntrada(entrada) || entrada.id !== id || this.confirmada(entrada.channel, entrada.id)) {
          await registos.apagar(nome).catch(() => {})
          continue
        }
        this.#conhecidas.set(id, entrada)
      }
    } finally {
      chave.fill(0)
    }
    return [...this.#conhecidas.values()].sort((a, b) => a.at - b.at)
  }

  #chave(): Uint8Array | null {
    if (!this.#porta.registos) return null
    const grupos = this.#porta.conteudo()?.gruposNoArmazem
    return grupos ? chaveDaCaixa(grupos.chave) : null
  }
}

/**
 * The outbox of a host (the web tab, the desktop main process): bound to the
 * session's vault and to its echoes. Both hosts build it the same way.
 */
/** An act of the outbox, as the session sends it. */
export async function enviarActo(
  session: Pick<Session, "editMessage" | "deleteMessage" | "reactToMessage" | "salaPublica">,
  entrada: ActoPendente,
): Promise<void | "guardado"> {
  const { acto } = entrada
  if (acto.t === "edit") {
    await session.editMessage(entrada.channel, acto.target, acto.body, {
      ...(acto.closePoll ? { closePoll: true as const } : {}),
      id: entrada.id,
      at: entrada.at,
    })
  } else if (acto.t === "redact") await session.deleteMessage(entrada.channel, acto.target, { id: entrada.id, at: entrada.at })
  else await session.reactToMessage(entrada.channel, acto.target, acto.emoji, acto.remove)
  // The public room signs and waits for the server's answer: a send there resolves when the server stored it.
  if (session.salaPublica.canal === entrada.channel) return "guardado"
}

export function caixaDoAnfitriao(
  session: Pick<Session, "on" | "identity" | "editMessage" | "deleteMessage" | "reactToMessage" | "salaPublica" | "channelCaughtUp" | "heldByOutbox">,
  vault: { readonly unlocked: boolean; readonly contents: VaultContents },
  registos: RegistosDaCaixa | undefined,
): CaixaDeSaida {
  const caixa = new CaixaDeSaida({
    registos,
    conteudo: () => (vault.unlocked ? vault.contents : null),
    eu: () => {
      try {
        return session.identity.address
      } catch {
        return null
      }
    },
  })
  session.on("eco", (evento) => caixa.aoEco(evento.id))
  // Deleting, editing and reacting (1.4.17): the session's own calls, with the record's id and time.
  caixa.ligarActos(
    (entrada) => enviarActo(session, entrada),
    (channel) => session.channelCaughtUp(channel),
  )
  session.on("ecoDaReaccao", (evento) => caixa.aoEcoDaReaccao(evento.channel, evento.target, evento.emoji, evento.remove))
  /*
    What waits goes out again at the `channels` event: each connection fires
    it after the session has marked its channels to recover. At the `online`
    event itself nothing is marked yet, and an act the server already has would
    go out a second time instead of being recognised by the recovery (the
    session's send waits for it). The event also fires when a channel comes or
    goes; with nothing waiting that costs nothing, and with no connection the
    send has no path and the act keeps waiting.
  */
  session.heldByOutbox = (channel, payload) => caixa.holds(channel, payload)
  session.on("channels", () => void caixa.repetirActos())
  // A room this device hears again: what waited for it goes out (A-1).
  session.on("surdez", () => void caixa.repetirActos())
  // A frame that left on a connection that died may be lost: its act is tried again on the next one.
  session.on("connection", ({ state }) => {
    if (state !== "online") caixa.ligacaoCaiu()
  })
  return caixa
}
