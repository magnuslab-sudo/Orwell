import { STAMP_AHEAD_MAX_MS, stampWithinDeviceBound } from "@enclave/protocol"

/*
  The stamps of channel state, bound on receipt (P-3, 1.4.20).

  Channel state is "newest stamp wins", and the stamp is the author's clock. The
  public room refuses a stamp far past the event's own time (1.4.7); an MLS
  community took any, so one act stamped in the year 285616 held its key for
  ever, the founder's later acts included.

  The rule. The reference is the server minute of the event, which is the same on
  every device that reads it, live or in recovery days later:

  - up to `STAMP_AHEAD_MAX_MS` past the minute: the stamp counts as it is;
  - past that, up to a day: a device with a wrong clock. The act counts, as if
    stamped at the server minute, so it cannot hold the key;
  - more than a day: the act only fills an empty key.

  An act that reaches this device with no server minute (a report, the Welcome
  portrait, the channel cofre, a sibling's records) has only this device's best
  idea of the server time. Past the bound it only fills an empty key, so saying
  a far-future act again never makes it stronger.

  The stamp the author signed is kept in `at` (the digest, the signature and older
  clients read it). `ef` is what competes, only present when it differs.

  A record stored before this rule has no `ef`. Compared with a new act, a stored
  stamp past the bound no longer holds (`agora`): this is the way out for a
  community already held by a far-future stamp.
*/

/** The value of a stamp that only fills an empty key. Above the `0` of a field left unset. */
export const FILL_ONLY_STAMP = 1

export interface StampedRecord {
  at: number
  ef?: number | undefined
}

/** The stamp a record competes with. `now`: a stored stamp far past it does not hold. */
export function competingStamp(record: StampedRecord, now?: number): number {
  if (record.ef !== undefined) return record.ef
  return now !== undefined && record.at > now + STAMP_AHEAD_MAX_MS ? FILL_ONLY_STAMP : record.at
}

/**
 * What an arriving stamp counts as, or `undefined` when it counts as it is.
 * `minute`: the server minute of the event; without one, `now` is the reference.
 */
export function effectiveStamp(stamp: number, minute: number | undefined, now: number): number | undefined {
  const reference = minute === undefined ? now : minute * 60_000
  if (stamp <= reference + STAMP_AHEAD_MAX_MS) return undefined
  return minute !== undefined && stampWithinDeviceBound(stamp, reference) ? reference : FILL_ONLY_STAMP
}

/**
 * Whether an act heard now replaces the one held, for the records without a full
 * `venceCarimbo` (bans, timeouts, slow mode): the later stamp, then the later `seq`.
 */
export function laterAct(held: StampedRecord & { order?: number | undefined }, incoming: StampedRecord & { order?: number | undefined }, now?: number): boolean {
  const before = competingStamp(held, now)
  const after = competingStamp(incoming)
  if (before !== after) return after > before
  return (incoming.order ?? -1) >= 0 && (held.order ?? -1) >= 0 && (incoming.order as number) > (held.order as number)
}
