import { type EstadoDePermissoes, type Payload, permissoesEm as powersIn } from "@enclave/protocol"
import { venceCarimbo } from "../dobras.js"
import { entradasDoCanal, type HeldAct, type VaultContents } from "../vault.js"
import { competingStamp, effectiveStamp, type StampedRecord } from "./actStamps.js"
import { isServerAccepted } from "./serverAccepted.js"

/*
  May this account do this here? Asked by the RECEIVER (1.4.20).

  The server of an MLS community carries ciphertext: it cannot refuse an act. A
  hidden button and a refusal in `send` stop only honest apps. Until 1.4.19 a
  receiver applied several acts without asking (deleting the community, changing a
  room, a category or the community name), and took others from anyone who still had
  the role in the record, banned or removed people included.

  Every act that changes what other people see goes through this module, whatever
  brought it: live, recovery, a report, the Welcome portrait, the channel cofre.
  `ActOrigin` says which, because each way proves a different thing:

  - `live`: a frame of the group, live or in recovery. MLS proves the sender was a
    member when it was sent, and the frame has a server minute;
  - `report`: another member passes on a signed act. The signature proves who wrote
    it, never when;
  - `cofre`: the same, read from the channel cofre;
  - `portrait`: the state the inviter gives a newcomer, who holds nothing yet. Its
    authors may have left since: a role given by someone who left still counts, as it
    does for everyone who was there;
  - `cofre-first`: the channel cofre, read by a newcomer with no portrait (joined by a
    link). Any member writes there, so its authors are judged as in `cofre`. Only the
    rooms may be filled in as from a portrait, and those stay provisional.
*/
export type ActOrigin = "live" | "report" | "cofre" | "cofre-first" | "portrait"

export interface ReceiverAuthorityPort {
  contents(): VaultContents
  me(): string
  now(): number
  /** The public room judges its events on the server (`isServerAccepted`), and has no group tree. */
  isPublicRoom(channel: string): boolean
  isDirect(channel: string): boolean
  /** Whose profile feed this is, or null. */
  feedOwner(channel: string): string | null
  isAccountChannel(channel: string): boolean
  commonRoom(): string | null
  /** The permission state, counting what arrived and waits for the vault write. */
  stateFor(channel: string, author: string, room: string): EstadoDePermissoes
  /** Accounts with a leaf here (for a private room, its community's too), or null when there is no tree to ask. */
  accountsIn(channel: string): ReadonlySet<string> | null
}

/** The provisional rooms a channel holds at most: said by someone without authority, to a device that knew nothing. */
export const PROVISIONAL_ROOMS_MAX = 200
/** Acts held for lack of authority: per channel, and per author in it. */
export const HELD_ACTS_MAX = 32
export const HELD_ACTS_PER_AUTHOR = 4
const HELD_ACT_MAX_CHARS = 8_000

/** An arrival, as `#recordPayload` knows it. */
export interface Arrival {
  origin: ActOrigin
  seq: number
  /** The server minute of the event, when there is one. */
  minute?: number | undefined
}

export class ReceiverAuthority {
  readonly #p: ReceiverAuthorityPort
  #newestMinute = 0

  constructor(port: ReceiverAuthorityPort) {
    this.#p = port
  }

  // ------------------------------------------------------------------ time

  noteMinute(minute: number | undefined): void {
    if (minute !== undefined && minute > this.#newestMinute) this.#newestMinute = minute
  }

  /** The best server time this device knows: its own clock, or a later server minute. */
  clock(): number {
    return Math.max(this.#p.now(), this.#newestMinute * 60_000)
  }

  /** `{ ef }` when the stamp does not count as it is. See `actStamps.ts`. */
  stamp(at: number, minute?: number): { ef?: number } {
    const ef = effectiveStamp(at, minute, this.clock())
    return ef === undefined ? {} : { ef }
  }

  // ------------------------------------------------------------- the author

  /**
   * Whether this account may still act here at all: not banned when it acted, and
   * still in the community when only a signature speaks for it (P-2).
   *
   * A signed act has the date its author chose. Someone banned or removed can sign
   * one today with any date and hand it to a member who passes it on, so a report or
   * the cofre counts only from who is here now. What they did while they had the
   * authority is already in the record of everyone who was here, and stays.
   */
  standing(channel: string, author: string, at: number, arrival: Arrival): boolean {
    if (author === this.#p.me() || this.#p.isPublicRoom(channel) || this.#p.isDirect(channel)) return true
    const ban = this.#p.contents().banimentos?.[channel]?.[author]
    if (ban?.banned) {
      const since = competingStamp(ban)
      if (arrival.origin === "live") {
        // Recovery of what they did before the ban still counts: the server minute says when.
        if (arrival.minute === undefined || (arrival.minute + 1) * 60_000 > since) return false
      } else if (arrival.origin !== "portrait" || at > since) return false
    }
    if (arrival.origin === "live" || arrival.origin === "portrait") return true
    if (this.#p.contents().channelFounder[channel]?.address === author) return true
    const accounts = this.#p.accountsIn(channel)
    return accounts === null || accounts.has(author)
  }

  /**
   * Whether this deletion, passed on by a member, was signed by someone banned after
   * the ban: dated after it, or about a message written after it. A banned moderator
   * keeps the role in the record, and a signature has the date its author chose.
   */
  deletesAfterBan(channel: string, author: string, redact: { target: string; redactedAt: number }): boolean {
    const ban = this.#p.contents().banimentos?.[channel]?.[author]
    if (!ban?.banned || this.#p.isPublicRoom(channel)) return false
    const since = competingStamp(ban)
    if (redact.redactedAt > since) return true
    const target = entradasDoCanal(this.#p.contents(), channel).find((entry) => entry.payload["id"] === redact.target)
    return target !== undefined && target.at > since
  }

  // --------------------------------------------------------------- arranging

  /**
   * Whether the author may state this room, category or community name: the rule the
   * sender's app holds (`upsertRoom`, `upsertCategory`, `updateSpaceMeta`).
   */
  mayArrange(channel: string, author: string, payload: Payload): boolean {
    if (isServerAccepted(payload)) return true
    const owner = this.#p.feedOwner(channel)
    if (owner !== null) return owner === author
    if (payload.t === "channel.meta") {
      return powersIn(this.#p.stateFor(channel, author, payload.room), author, { sala: payload.room }).includes("gerirsalas")
    }
    const state = this.#p.stateFor(channel, author, "")
    if (payload.t === "channel.category") {
      return powersIn(state, author).includes("gerirsalas") || powersIn(state, author, { categoria: payload.category }).includes("gerirsalas")
    }
    return payload.t === "space.meta" && powersIn(state, author).includes("renomear")
  }

  /**
   * Whether what someone without authority says may fill what this device lacks, as
   * provisional: it shows, and any act with authority replaces it whatever its stamp.
   *
   * Members without a role pass the rooms on to whoever joined while no
   * administrator was online (`revezarSalas`), so a device that holds nothing with
   * authority needs them. A device that does hold something takes no new room from
   * them: that is what a forged room looks like, and in the cofre too, where a role
   * with no power once was enough to add rooms to every device. A portrait comes whole
   * from the inviter.
   *
   * The community name is asked about alone: a newcomer often has the rooms from the
   * portrait and not the name (one with no signed author cannot travel there), and with
   * no name the list shows the address of the channel. Only the first such name, and
   * never from someone banned: from there on, a name comes from who may give it.
   */
  mayFill(channel: string, author: string, origin: ActOrigin, what: "arrangement" | "name" = "arrangement"): boolean {
    if (origin === "portrait" || this.#p.isDirect(channel)) return true
    const contents = this.#p.contents()
    if (contents.banimentos?.[channel]?.[author]?.banned) return false
    if (origin === "cofre-first" || !this.holdsArrangement(channel)) return true
    return what === "name" && contents.spaceMeta[channel] === undefined
  }

  /** Whether this device holds any room, category or name with authority here. */
  holdsArrangement(channel: string): boolean {
    const contents = this.#p.contents()
    const firm = (entries: Record<string, { prov?: true }> | undefined): boolean => Object.values(entries ?? {}).some((entry) => entry.prov !== true)
    const name = contents.spaceMeta[channel]
    return firm(contents.channelRooms[channel]) || firm(contents.channelCategories?.[channel]) || (name !== undefined && name.prov !== true)
  }

  // ------------------------------------------------------- the end of the channel

  /**
   * Whether this `space.removed` ends the channel on this device (H-1).
   *
   * `eliminar` with a known founder, the rule `deleteChannel` holds. Never in a
   * direct, a feed, the account channel or the common room: no app sends one there,
   * and what the other side may delete on this device is nothing. This account's own
   * devices always may.
   */
  mayEnd(channel: string, author: string, arrival: Arrival): boolean {
    if (author === this.#p.me()) return true
    if (this.#p.isDirect(channel) || this.#p.feedOwner(channel) !== null) return false
    if (this.#p.isAccountChannel(channel) || channel === this.#p.commonRoom() || this.#p.isPublicRoom(channel)) return false
    if (!this.standing(channel, author, 0, arrival)) return false
    const state = this.#p.stateFor(channel, author, "")
    return state.fundador !== null && powersIn(state, author).includes("eliminar")
  }

  // ---------------------------------------------------------------- held acts

  /**
   * Keep an act refused only because this device does not know the author's role yet.
   * The role can arrive after it: a member who joined by a link hears the traffic
   * before the roles. Judged again when the channel's authority changes (`release`).
   */
  hold(channel: string, act: HeldAct): boolean {
    if (this.#p.isDirect(channel) || this.#p.feedOwner(channel) !== null || JSON.stringify(act.payload).length > HELD_ACT_MAX_CHARS) return false
    const all = (this.#p.contents().heldActs ??= {})
    const held = (all[channel] ??= [])
    if (held.some((one) => one.seq === act.seq && one.by === act.by)) return false
    const own = held.filter((one) => one.by === act.by)
    if (own.length >= HELD_ACTS_PER_AUTHOR) held.splice(held.indexOf(own[0] as HeldAct), 1)
    held.push(act)
    if (held.length > HELD_ACTS_MAX) held.splice(0, held.length - HELD_ACTS_MAX)
    return true
  }

  /**
   * The held acts whose author had the authority BEFORE the act, now that the roles
   * changed. A later promotion never brings back an act from before it. A role said
   * again after the act keeps its old date, and that date counts too: it was already
   * accepted from someone who may give it.
   */
  release(channel: string, allowed: (act: HeldAct) => boolean): HeldAct[] {
    const all = this.#p.contents().heldActs
    const held = all?.[channel]
    if (!all || !held) return []
    const out = held.filter((act) => this.#heldRoleAt(channel, act) && allowed(act))
    if (out.length === 0) return []
    const left = held.filter((act) => !out.includes(act))
    if (left.length > 0) all[channel] = left
    else delete all[channel]
    return out
  }

  #heldRoleAt(channel: string, act: HeldAct): boolean {
    const contents = this.#p.contents()
    if (this.#p.stateFor(channel, act.by, "").fundador === act.by) return true
    const given = contents.channelMemberRolesAt?.[channel]?.[act.by]
    if (!given) return false
    const before = (record: StampedRecord & { seq?: number | undefined }): boolean =>
      (record.seq !== undefined && record.seq >= 0 && act.seq >= 0 && record.seq < act.seq) || competingStamp(record) <= act.when
    if (!before(given)) return false
    const roles = contents.channelMemberRoles[channel]?.[act.by] ?? []
    return roles.every((role) => {
      const definition = contents.channelRoles[channel]?.[role]
      return definition === undefined || before(definition)
    })
  }
}

/** A room, a category or the community name, stored or arriving. `aut`: said by someone who may. */
type Arranged = StampedRecord & { seq?: number | undefined }

/**
 * Whether an arriving room, category or community name replaces the one stored.
 * Authority first, then the stamps: what someone who may arrange it says replaces a
 * provisional record whatever the stamps, and never gives way to someone who may not.
 */
export function replacesRecord(stored: (Arranged & { prov?: true | undefined }) | undefined, arriving: Arranged & { aut: boolean }, now: number): boolean {
  if (!stored) return true
  if (arriving.aut !== (stored.prov !== true)) return arriving.aut
  return venceCarimbo(stored, arriving, now)
}

/** The marks a record keeps of how it arrived. */
export function markOf(arriving: { ef?: number | undefined; aut: boolean }): { ef?: number; prov?: true } {
  return { ...(arriving.ef !== undefined ? { ef: arriving.ef } : {}), ...(arriving.aut ? {} : { prov: true as const }) }
}
