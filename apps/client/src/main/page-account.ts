/**
 * The account the page on screen has open (M-1, 1.4.20).
 *
 * Deleting an account makes another one of this device active, and the vault
 * folder moves to it. The page still on screen belongs to the deleted account
 * until it reloads: whatever it asks for in that time must not touch the other
 * account. A second delete does nothing, and a new account is refused.
 */
/** What the person chose: this device, or every device of the account (M-3). */
export type DeletionReach = "device" | "everywhere"

export interface PageAccountHost {
  /** The active account, read now. */
  active(): string
  /** Deletes the active account and moves the vault to the next one. */
  destroy(reach: DeletionReach): Promise<void>
}

export class PageAccount {
  readonly #host: PageAccountHost
  #deleting: Promise<void> | null = null
  #gone = false

  constructor(host: PageAccountHost) {
    this.#host = host
  }

  /** Deletes the account of this page, once: a second call shares the first, or finds nothing to do. */
  delete(reach: DeletionReach = "device"): Promise<void> {
    if (this.#gone) return Promise.resolve()
    this.#deleting ??= (async () => {
      const before = this.#host.active()
      await this.#host.destroy(reach)
      this.#gone = this.#host.active() !== before
    })().finally(() => {
      this.#deleting = null
    })
    return this.#deleting
  }

  /** Before anything that writes a new account. */
  assertHere(): void {
    if (this.#gone || this.#deleting) throw new Error("there is no such account on this device")
  }

  /** The page reloaded: it now belongs to the active account. */
  reloaded(): void {
    this.#gone = false
  }
}
