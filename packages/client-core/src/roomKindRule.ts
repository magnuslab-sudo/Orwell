/**
 * The voice/text rule of 1.4.0 in the core (decision 3): text never goes
 * into a voice room, call signalling never goes into a text room. The rule
 * itself is pure and lives in the protocol (`roomAccepts`, `roomKindToKeep`);
 * this module is where the session asks it, with the room kinds this device
 * knows, the pending ones of the same catch-up page included.
 *
 * Four questions, each one hook in `session.ts`:
 *  - `refusalOnSend`: `send` refuses, with an error the interface shows.
 *  - `dropsOnArrival`: live arrival, catch-up and reports drop, from the cut
 *    minute on (`ROOM_KINDS_SPLIT_SINCE_MINUTE`).
 *  - `kindOf`: the kind of a room, for the call engine and the interface.
 *  - `keepRoomAuthority` (and `kindToStore`): the record drain keeps the stored kind and layout against a statement
 *    from someone who may not manage rooms, so a forged `channel.meta` cannot
 *    flip a room.
 *
 * The same pattern as `AntiEntropia` and `HistoricoEntreAparelhos`: a class that
 * receives a port built by the session and holds no state of its own.
 */
import {
  POLLS_LAYOUT,
  POLLS_ONLY_IN_POLLS_ROOMS_SINCE_MINUTE,
  roomAccepts,
  roomKindOf,
  roomKindRuleApplies,
  roomKindToKeep,
  roomUseOf,
} from "@enclave/protocol"
import type { Payload, RoomKind } from "@enclave/protocol"
import { venceCarimbo } from "./dobras.js"

/** The error `send` throws for text in a voice room. A stable key: the interface maps it to a code. */
export const ERRO_TEXTO_NA_SALA_DE_VOZ = "text does not go in a voice room"
/** The error `send` (and the call engine) throws for call signalling in a text room. */
export const ERRO_CHAMADA_NA_SALA_DE_TEXTO = "a call does not go in a text room"
/** The error `send` throws for a poll outside a polls room (12/2026). A stable key: the interface maps it to a code. */
export const ERRO_VOTACAO_FORA_DA_SALA = "a poll goes only in a polls room"

/** A room record, as the vault keeps it (`channelRooms`) or as it waits for the write. */
export interface RoomRecord {
  at: number
  seq?: number | undefined
  payload: unknown
  por?: string | undefined
}

export interface RoomKindPort {
  /** A direct conversation: one room, both uses. Never judged. */
  isDirect(channel: string): boolean
  /** The stored room records of this channel (`channelRooms`). */
  storedRooms(channel: string): Readonly<Record<string, RoomRecord>> | undefined
  /** The room declarations heard and not yet written, in arrival order. */
  pendingRooms(channel: string): readonly (RoomRecord & { room: string })[]
  /** Whether `address` may manage rooms here (`gerirsalas`, the founder included). */
  mayManageRooms(channel: string, address: string): boolean
  /** The cut minute in force (a session static, so a test can move it). */
  sinceMinute(): number
  /** The cut minute of "polls only in polls rooms". Absent: `POLLS_ONLY_IN_POLLS_ROOMS_SINCE_MINUTE`. */
  pollsSinceMinute?(): number
  now(): number
  /** A dropped event, for the log. `code` absent: `wrong-kind-dropped`. */
  dropped(channel: string, detail: string, code?: "wrong-kind-dropped" | "poll-outside-polls-room"): void
}

/** The layout of a room record's payload, or undefined for the usual conversation. */
const layoutDe = (payload: unknown): string | undefined => {
  const layout = (payload as { layout?: unknown } | undefined)?.layout
  return typeof layout === "string" && layout !== "" ? layout : undefined
}

/** The poll a payload carries: a `message` with a `poll` object. The shape is judged elsewhere (`votacaoGuardada`). */
const carriesPoll = (payload: { t: string }): boolean => {
  const poll = (payload as { poll?: unknown }).poll
  return payload.t === "message" && poll !== undefined && poll !== null
}

export class RoomKindRule {
  readonly #port: RoomKindPort

  constructor(port: RoomKindPort) {
    this.#port = port
  }

  /**
   * The kind of this room as this device knows it: the stored record, then the
   * pending declarations that win by stamp, each kept by the authority rule
   * (`roomKindToKeep`). The default room `""` of a channel that has rooms is the
   * text room every community has. Undefined: no record yet, or a channel
   * without rooms (a direct, a feed, the account channel).
   */
  kindOf(channel: string, room: string): RoomKind | undefined {
    const stored = this.#port.storedRooms(channel)
    const pending = this.#port.pendingRooms(channel)
    let current: RoomRecord | undefined = stored?.[room]
    let kind: RoomKind | undefined = current ? roomKindOf(current.payload) : undefined
    for (const declaration of pending) {
      if (declaration.room !== room || !venceCarimbo(current, declaration)) continue
      kind = roomKindToKeep(
        kind === undefined ? undefined : { kind },
        declaration.payload,
        declaration.por !== undefined && this.#port.mayManageRooms(channel, declaration.por),
      )
      current = declaration
    }
    if (kind !== undefined || room !== "") return kind
    const hasRooms = (stored !== undefined && Object.keys(stored).length > 0) || pending.length > 0
    return hasRooms ? "text" : undefined
  }

  /**
   * How this room is read (`layout` in `channel.meta`), or undefined for the usual
   * conversation: the stored record, then the pending declarations that win by
   * stamp. A declaration from someone who may not manage rooms keeps the layout
   * it found (`keepRoomAuthority`, the same rule the record drain applies).
   */
  layoutOf(channel: string, room: string): string | undefined {
    let current: RoomRecord | undefined = this.#port.storedRooms(channel)?.[room]
    let layout = layoutDe(current?.payload)
    for (const declaration of this.#port.pendingRooms(channel)) {
      if (declaration.room !== room || !venceCarimbo(current, declaration)) continue
      if (declaration.por !== undefined && this.#port.mayManageRooms(channel, declaration.por)) layout = layoutDe(declaration.payload)
      current = declaration
    }
    return layout
  }

  /** Whether this room is a polls room (`layout: "polls"`). A direct conversation has none. */
  isPollsRoom(channel: string, room: string): boolean {
    return !this.#port.isDirect(channel) && this.layoutOf(channel, room) === POLLS_LAYOUT
  }

  /**
   * Whether this message carries a poll outside a polls room, received at the
   * server minute `minute`, so it reads as its body (polls only in polls rooms,
   * 12/2026). The receiver decides, as with every other power: an altered app can
   * still send the `poll`, and an honest one reads it as the text it also is.
   *
   * Before the cut (`pollsSinceMinute`), an old poll keeps its card: nothing a
   * person said is lost. A channel with no rooms yet has no polls room either.
   */
  pollOutOfPlace(channel: string, sender: string, payload: Payload, minute?: number): boolean {
    if (!carriesPoll(payload)) return false
    const since = this.#port.pollsSinceMinute?.() ?? POLLS_ONLY_IN_POLLS_ROOMS_SINCE_MINUTE
    if (!roomKindRuleApplies(minute, this.#port.now(), since)) return false
    const room = typeof (payload as { room?: unknown }).room === "string" ? (payload as { room: string }).room : ""
    if (this.isPollsRoom(channel, room)) return false
    this.#port.dropped(channel, `${channel}: votação de ${sender} fora de uma sala de votações, lida como mensagem`, "poll-outside-polls-room")
    return true
  }

  /** Whether a call may live in this room. A direct, or a room not known yet: yes. */
  takesCalls(channel: string, room: string): boolean {
    if (this.#port.isDirect(channel)) return true
    return this.kindOf(channel, room) !== "text"
  }

  /** The error to throw when this payload may not leave into its room, or null. Always judged: this client never writes across the rule. */
  refusalOnSend(channel: string, payload: Payload): string | null {
    // A poll only in a polls room (12/2026), a direct conversation included. Receivers judge it anyway: `pollOutOfPlace`.
    if (carriesPoll(payload) && !this.isPollsRoom(channel, roomUseOf(payload)?.room ?? "")) return ERRO_VOTACAO_FORA_DA_SALA
    if (this.#port.isDirect(channel)) return null
    const use = roomUseOf(payload)
    if (use === null) return null
    if (roomAccepts(this.kindOf(channel, use.room), payload)) return null
    return use.kind === "text" ? ERRO_TEXTO_NA_SALA_DE_VOZ : ERRO_CHAMADA_NA_SALA_DE_TEXTO
  }

  /**
   * Whether this event, received at the server minute `minute`, breaks the rule
   * and so is dropped: not stored, not shown, not handed to the call.
   *
   * Judged at arrival, in server order, against the kinds this device has at
   * that point, and never again, like the read-only rule. Before the cut
   * minute nothing is dropped: text written in a voice room then stays in the
   * vault and the interface does not draw it (decision D8). A room not known
   * yet: kept (`roomAccepts`).
   */
  dropsOnArrival(channel: string, sender: string, payload: Payload, minute?: number): boolean {
    if (this.#port.isDirect(channel)) return false
    const use = roomUseOf(payload)
    if (use === null) return false
    if (!roomKindRuleApplies(minute, this.#port.now(), this.#port.sinceMinute())) return false
    if (roomAccepts(this.kindOf(channel, use.room), payload)) return false
    const what = use.kind === "text" ? "texto numa sala de voz" : "chamada numa sala de texto"
    this.#port.dropped(channel, `${channel}: ${payload.t} de ${sender} (${what}) descartado`)
    return true
  }

  /**
   * The kind a stored room keeps when `incoming`, from `por`, replaces it. See
   * `roomKindToKeep`: only someone who may manage rooms changes it.
   */
  kindToStore(channel: string, stored: RoomRecord | undefined, incoming: unknown, por: string): RoomKind {
    return roomKindToKeep(stored?.payload, incoming, this.#port.mayManageRooms(channel, por))
  }

  /**
   * The acts of authority in a room record about to be stored (`next`, a copy of
   * `incoming` from `por`): the kind (1.4.0) and the layout (12/2026). Receiver
   * authority, like the 1.4.8 category rules (`keepRoomCategory`): without
   * `gerirsalas`, the kind and the layout stay as stored (a new room gets none),
   * and the rest of the declaration is judged as before. Every device applies the
   * same rule to the same records, so the state does not fork. Before this, anyone
   * in the channel could turn a text room into a polls room, or take a polls room's
   * layout away, with a forged `channel.meta`.
   */
  keepRoomAuthority(next: Record<string, unknown>, channel: string, stored: RoomRecord | undefined, incoming: unknown, por: string): void {
    const may = this.#port.mayManageRooms(channel, por)
    next["kind"] = roomKindToKeep(stored?.payload, incoming, may)
    if (may) return
    const anterior = layoutDe(stored?.payload)
    if (anterior !== undefined) next["layout"] = anterior
    else delete next["layout"]
  }
}
