/*
  The deafness rule of a channel: how many failures in a row, and for how
  long (D9 split, an E1 leftover moved in 1.3.42). Pure, moved from `session.ts`
  as it was, re-exported by it.
*/

/**
 * How many failures in a row, and for how long, before declaring deafness.
 *
 * Both conditions together, and the second is what matters. A dead place always
 * fails: messages keep arriving and none open, indefinitely. A burst of frames
 * that do not open for another reason, our own echoes when the reference log
 * was lost in a restart, repeated handshakes, garbage, exhausts itself in
 * milliseconds.
 *
 * With the count alone, three echoes in a row were enough for the device to
 * declare itself deaf, ask for a new seat, and trigger a reseat that wipes the
 * channel history for future privacy. In a call, dozens of messages trade hands
 * per second, and it was exactly during call tests that a channel collected four
 * invites for the same member.
 */
export const DEAF_FAILURES = 5
export const DEAF_WINDOW_MS = 30_000

/** The state of consecutive failures on a channel. */
export interface FalhasSeguidas {
  falhas: number
  /** When the series started. Reset to zero by any success. */
  desde: number
}

/** See DEAF_FAILURES. Exported to be testable without a full session. */
export function surdezConfirmada(estado: FalhasSeguidas, agora: number, limiar = DEAF_FAILURES): boolean {
  return estado.falhas >= limiar && agora - estado.desde >= DEAF_WINDOW_MS
}
