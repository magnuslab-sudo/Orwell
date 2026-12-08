import type { Clock } from "./plugin.js"

/**
 * The send cap of one community: at most `perMinute` sends in any 60 s.
 *
 * The server's caps are per account (the public room: 30 sends per minute),
 * and a client that keeps sending into a refusal gets its connection closed.
 * So the bots stay under the cap on their own side and never test it. A send
 * over the cap waits for its place; nothing is dropped.
 */
export class RateCap {
  readonly #perMinute: number
  readonly #clock: Clock
  readonly #now: () => number
  readonly #done: number[] = []
  #tail: Promise<void> = Promise.resolve()

  constructor(perMinute: number, clock: Clock, now: () => number) {
    this.#perMinute = perMinute
    this.#clock = clock
    this.#now = now
  }

  /** Resolves when this send may go. Sends go in the order they asked. */
  turn(): Promise<void> {
    const mine = this.#tail.then(() => this.#waitForPlace())
    this.#tail = mine.catch(() => {})
    return mine
  }

  async #waitForPlace(): Promise<void> {
    for (;;) {
      const now = this.#now()
      while (this.#done.length > 0 && this.#done[0]! <= now - 60_000) this.#done.shift()
      if (this.#done.length < this.#perMinute) {
        this.#done.push(now)
        return
      }
      const wait = this.#done[0]! + 60_000 - now
      await new Promise<void>((resolve) => this.#clock.setTimeout(resolve, wait))
    }
  }
}
