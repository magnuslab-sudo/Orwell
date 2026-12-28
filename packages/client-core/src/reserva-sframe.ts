/**
 * Which SFrame counters a sender may use (D-1, D-2).
 *
 * The SFrame nonce is salt XOR counter, so a counter used twice with one key is
 * a broken cipher: the XOR of the two frames, and forged frames. Two rules keep
 * that from happening:
 *
 *  1. **Reserve, write, then use.** A sender only counts inside blocks that are
 *     already on the disk (`Session.reservarContadorSframe`). It asks for the
 *     next block before the current one ends, and with no block left it stops.
 *  2. **A fresh sender also starts after the clock.** A write can be confirmed
 *     and still be lost (a power cut, an older copy of the vault). The stored
 *     number is then too low, and the clock is not: it moves faster than any
 *     sender counts, so a new sender lands after everything the lost block held.
 *
 * Both only ever SKIP counters. A receiver takes a jump forward, also in the
 * oldest client in use.
 */

/** Mutable only for tests, which use a small block. */
export const RESERVA_SFRAME = {
  /**
   * Counters per block. A call with voice, screen and screen sound uses about
   * 130 per second, so a block is about two hours of it.
   */
  bloco: 1_000_000,
}

/** Counters per second of clock: far above what one sender can use (about 200). */
const PASSO_DO_RELOGIO = 64_000
/** 1 January 2026, UTC, in seconds. The clock floor counts from here. */
const INICIO_DO_RELOGIO = 1_767_225_600
/** The clock never takes more than half of the space: a device with a mad clock keeps the rest. */
const TECTO_DO_RELOGIO = 2 ** 47

/** Where the clock says a fresh sender may start. Whole seconds: the header is not encrypted. */
export function pisoDoRelogio(agoraMs: number): number {
  const piso = (Math.floor(agoraMs / 1000) - INICIO_DO_RELOGIO) * PASSO_DO_RELOGIO
  return piso > 0 && piso < TECTO_DO_RELOGIO ? piso : 0
}

/**
 * Where the next block starts.
 *
 * @param guardado the end of the last block written for this key, if any.
 * @param desde the end of the block a LIVE sender still holds. It continues from
 * there with no gap: a gap in the middle of a call makes receivers drop the
 * frames that arrive out of order around it. Absent for a fresh sender, which
 * starts after the clock.
 */
export function inicioDoBloco(guardado: number | undefined, desde: number | undefined, agoraMs: number): number {
  return Math.max(guardado ?? 0, desde ?? pisoDoRelogio(agoraMs))
}
