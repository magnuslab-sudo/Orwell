/**
 * How far ahead an author's own stamp may be (1.4.7, U4).
 *
 * State in this protocol is "newest stamp wins", and the stamp is the author's
 * clock (`assignedAt`, `definedAt`, `updatedAt`, a sealed name's `em`). With no
 * bound, one far-future stamp held its key for ever: every later change,
 * founder included, was "older" and refused. A stamp past its bound is
 * refused, and a stored one past it no longer holds its key.
 *
 * The bound stops only far-future stamps. Honest devices with a wrong clock
 * (two hours ahead, one hour late) must keep working, so it is not tight.
 */

/**
 * Bound against the event's own `em` (public room). The server keeps `em`
 * within one hour of its clock (`pub-relogio`), so two honest `em` can be two
 * hours apart. An honest write builds on the held stamp plus one: a device one
 * hour late builds on a stamp from a device one hour ahead. Two hours, plus ten
 * minutes for drift. A far-future stamp holds at most about three hours.
 */
export const STAMP_AHEAD_MAX_MS = 2 * 60 * 60_000 + 10 * 60_000

/**
 * Bound against the receiving device's own clock (no server time: private
 * room `filho.meta`, sealed names, the build in `nextStamp`). That clock can be
 * wrong itself, so the margin is one day: a far-future stamp holds at most a
 * day, not for ever.
 */
export const DEVICE_STAMP_AHEAD_MAX_MS = 24 * 60 * 60_000

/** Whether `stamp` is at most `STAMP_AHEAD_MAX_MS` past `reference` (an event's `em`). */
export function stampWithinBound(stamp: number, reference: number): boolean {
  return stamp <= reference + STAMP_AHEAD_MAX_MS
}

/** Whether `stamp` is at most `DEVICE_STAMP_AHEAD_MAX_MS` past this device's clock `now`. */
export function stampWithinDeviceBound(stamp: number, now: number): boolean {
  return stamp <= now + DEVICE_STAMP_AHEAD_MAX_MS
}

/**
 * The stamp for a new write over a held one: `now`, or the held stamp plus one
 * when that is later (so the write wins on every device, also when this
 * device's clock is late or the held stamp came from a device that is ahead).
 * A held stamp past the device bound is ignored: building on it would be
 * refused everywhere.
 */
export function nextStamp(held: number | undefined, now = Date.now()): number {
  const after = (held ?? 0) + 1
  return stampWithinDeviceBound(after, now) ? Math.max(now, after) : now
}
