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
 *  - `kindToStore`: the record drain keeps the stored kind against a statement
 *    from someone who may not manage rooms, so a forged `channel.meta` cannot
 *    flip a room.
 *
 * The same pattern as `AntiEntropia` and `HistoricoEntreAparelhos`: a class that
 * receives a port built by the session and holds no state of its own.
 */
import { roomAccepts, roomKindOf, roomKindRuleApplies, roomKindToKeep, roomUseOf } from "@enclave/protocol"
import type { Payload, RoomKind } from "@enclave/protocol"
import { venceCarimbo } from "./dobras.js"

/** The error `send` throws for text in a voice room. A stable key: the interface maps it to a code. */
export const ERRO_TEXTO_NA_SALA_DE_VOZ = "text does not go in a voice room"
/** The error `send` (and the call engine) throws for call signalling in a text room. */
export const ERRO_CHAMADA_NA_SALA_DE_TEXTO = "a call does not go in a text room"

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
  now(): number
  /** A dropped event, for the log. */
  dropped(channel: string, detail: string): void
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

  /** Whether a call may live in this room. A direct, or a room not known yet: yes. */
  takesCalls(channel: string, room: string): boolean {
    if (this.#port.isDirect(channel)) return true
    return this.kindOf(channel, room) !== "text"
  }

  /** The error to throw when this payload may not leave into its room, or null. Always judged: this client never writes across the rule. */
  refusalOnSend(channel: string, payload: Payload): string | null {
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
}
