/*
  The ban list's ordering rule, out of `session.ts` (1.4.7, U4).
*/

import { laterAct } from "./sessao/actStamps.js"

/** One entry of the ban list, as the vault keeps it (`banimentos`). */
export interface BanEntry {
  banned: boolean
  /** The author's time of the ban, shown in the list. */
  at: number
  por: string
  /** The server's `seq` of the event (public room only, 1.4.7). Absent in MLS channels and in entries kept before. */
  seq?: number
  /** MLS channels (1.4.20): what the stamp counts as, and the `seq` that breaks a tie. See `sessao/actStamps.ts`. */
  ef?: number
  order?: number
}

/**
 * Whether `incoming` replaces `held` in the ban list.
 *
 * In the public room the server orders bans (`seq`); the author's `em` may be
 * up to the server's clock tolerance ahead, and a ban stamped an hour ahead
 * outranked the lifting that came after it. So there the higher `seq` wins, and
 * an entry kept before 1.4.7 (no `seq`) gives way to one the server ordered. In
 * an MLS channel there is no server order for a ban: the newest stamp wins.
 */
export function banEntryWins(held: BanEntry | undefined, incoming: { at: number; seq?: number; ef?: number; order?: number }, now?: number): boolean {
  if (held === undefined) return true
  if (incoming.seq !== undefined) return held.seq === undefined || held.seq < incoming.seq
  return laterAct(held, incoming, now)
}
