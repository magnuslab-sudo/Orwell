/**
 * The server says this device has no seat in a channel it writes to (Error 350, 1.4.20).
 *
 * The refusal has several causes, and the warning named one for all of them and repaired
 * nothing. Here the cause is looked at first:
 *
 *  - a voice group of the public room, or the common room: the seat there is temporary, or
 *    comes from the card, and those paths take a new one. Nothing to say.
 *  - the account left or deleted the channel on another device: the group here is a leftover.
 *    It is dropped, and the sentence says that this account is not a member now. Asked first,
 *    like the last case: the mark of the exit can be older than a new seat.
 *  - this device is still in its pairing window (the account's manifest does not list it
 *    yet): the server refuses everything until the pairing ends. It waits.
 *  - anything else: ask for the seat. The server answers with a receipt only when the account
 *    has a place in the channel. Without one, the person is told, once.
 *
 * Every case leaves a line in the log with the cause.
 */
export type SeatLoss = "temporary" | "left" | "pairing" | "lost"

export interface SeatLostPort {
  cause(channel: string): SeatLoss
  /** Ask the channel's members for a seat (`channel.rejoin.request`). */
  ask(channel: string): void
  /** Drop the group of a channel the account left, and say so. */
  drop(channel: string): void
  /** Say that the seat is gone (Error 350). */
  tell(channel: string): void
  log(channel: string, detail: string): void
  online(): boolean
}

export class SeatLost {
  /** How long the server has to acknowledge the request. */
  static RECEIPT_MS = 10_000
  /** While pairing: how often to try, and for how long (the server's window is 2 minutes). */
  static PAIRING_EVERY_MS = 20_000
  static PAIRING_TRIES = 8

  readonly #waiting = new Map<string, ReturnType<typeof setTimeout>>()
  readonly #settled = new Set<string>()
  readonly #port: SeatLostPort

  constructor(port: SeatLostPort) {
    this.#port = port
  }

  /** A `no-seat` refusal. Once per channel and connection, not per frame: a call sends dozens a second. */
  refused(channel: string): void {
    if (this.#settled.has(channel) || this.#waiting.has(channel)) return
    this.#look(channel, 1)
  }

  /** The receipt of a seat request: the server knows the account in this channel. */
  receipt(channel: string): void {
    const timer = this.#waiting.get(channel)
    if (timer === undefined) return
    clearTimeout(timer)
    this.#waiting.delete(channel)
    // The members have the request now. A new refusal is looked at again.
    this.#port.log(channel, "no-seat: the server knows the seat now")
  }

  forget(channel: string): void {
    clearTimeout(this.#waiting.get(channel))
    this.#waiting.delete(channel)
    this.#settled.delete(channel)
  }

  /** The connection dropped: its clocks go with it, or one would speak for a request the new connection never made. */
  dropped(): void {
    for (const timer of this.#waiting.values()) clearTimeout(timer)
    this.#waiting.clear()
  }

  reset(): void {
    for (const timer of this.#waiting.values()) clearTimeout(timer)
    this.#waiting.clear()
    this.#settled.clear()
  }

  #look(channel: string, attempt: number): void {
    const cause = this.#port.cause(channel)
    this.#port.log(channel, `no-seat: ${cause}, attempt ${attempt}`)
    if (cause === "temporary") {
      this.#settled.add(channel)
      return
    }
    this.#port.ask(channel)
    const pairing = cause === "pairing" && attempt < SeatLost.PAIRING_TRIES
    this.#waiting.set(
      channel,
      setTimeout(
        () => {
          this.#waiting.delete(channel)
          // The connection dropped meanwhile: no answer means nothing. The next refusal looks again.
          if (!this.#port.online()) return
          if (pairing) {
            this.#look(channel, attempt + 1)
            return
          }
          this.#settled.add(channel)
          if (cause === "left") this.#port.drop(channel)
          else this.#port.tell(channel)
        },
        pairing ? SeatLost.PAIRING_EVERY_MS : SeatLost.RECEIPT_MS,
      ),
    )
  }
}
