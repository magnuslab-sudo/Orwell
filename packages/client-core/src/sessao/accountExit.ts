/*
  The account leaves: one channel, all of them, or this device for good. Erasing the vault
  is the caller's; here is what has to be said to the others before it.
*/
import { checkDeletion, prepareDeletion, type AccountDeletionHost, type DeletionScope } from "../conta/accountDeletion.js"

export interface AccountExitPort {
  /** An identity in memory and an unlocked vault. */
  open(): boolean
  /** Channels with a group in the vault, and with one in memory. */
  storedChannels(): readonly string[]
  openChannels(): Iterable<string>
  leaveChannel(channel: string): Promise<void>
  forgetChannel(channel: string): Promise<void>
  host(): AccountDeletionHost
  askServerToForget(): Promise<void>
}

export class AccountExit {
  /** Channels the person is leaving now: their `channel.unsubscribe` speaks for the whole account. */
  readonly #leaving = new Set<string>()
  /** This device is leaving, or left, the account by its own hand (`prepare`). */
  leftThisDevice = false
  readonly #port: AccountExitPort

  constructor(port: AccountExitPort) {
    this.#port = port
  }

  isLeaving(channel: string): boolean {
    return this.#leaving.has(channel)
  }

  /** Forget a channel, and leave it at the server for the whole account. */
  async forget(channel: string): Promise<void> {
    this.#leaving.add(channel)
    try {
      await this.#port.forgetChannel(channel)
    } finally {
      this.#leaving.delete(channel)
    }
  }

  /**
   * Leave ALL channels, and say which ones you could not leave.
   *
   * This is the step missing from account deletion. `Vault.destroy()` cleared
   * the local vault and nothing else: the leaf stayed in the tree of each channel,
   * the person stayed in the member list for everyone, and, what is worse than
   * the visible symptom, **the epoch did not advance**, so the future secrecy
   * that a departure should guarantee never happened. It was reported like this:
   * "I deleted an account and it stays visible in the channel".
   *
   * Does not throw: returns the list of what was left unsaid, because the caller
   * must be able to decide. And the caller always decides the same way, by default
   * (see `prepare`), but the decision is theirs, not this
   * function's.
   *
   * One channel at a time, on purpose: each exit waits for the server receipt,
   * and the wait is by `ref`. In parallel, what fails stops being traceable to a
   * channel, and the returned list is precisely the list of channels.
   *
   * Idempotent by construction: what leaves is dropped, so a second attempt only
   * retries what failed.
   *
   * **The list comes from both vault and memory, and the vault part is essential.**
   * Groups only enter `#groups` in `restore()`, and `restore()` runs inside
   * `connect()`. A session that opened without network, which is precisely the
   * situation where exit cannot exit, has empty memory and a full vault, and
   * asking memory alone answered "there are no channels to leave". That let you
   * delete the account with all leaves in the tree: the original defect again,
   * by another door. A channel that exists only in the vault cannot be dropped
   * (there is no group to encrypt the request with), so it counts as stuck, which
   * is the right answer, because you did not leave it.
   *
   * @returns channels you could NOT leave. Empty is the good outcome.
   */
  async leaveAllChannels(): Promise<string[]> {
    const presos: string[] = []
    const guardados = this.#port.storedChannels()
    for (const canal of new Set([...this.#port.openChannels(), ...guardados])) {
      try {
        await this.#port.leaveChannel(canal)
      } catch {
        presos.push(canal)
      }
    }
    return presos
  }

  /**
   * What must run well BEFORE the vault is destroyed.
   *
   * **The decision that was pending, and the one that was made: leave first, and
   * do not destroy if you cannot leave.** Both answers cost something. Destroying
   * anyway costs the worst: the person hits delete, the vault vanishes, and their
   * leaf stays in the tree of each channel forever, because the only device in
   * the world that could ask to leave just threw away the keys it would ask with.
   * It stays visible in the list, with the epoch frozen, and no one removes it
   * except by hand by a member with the power to expel. Refusal costs far less:
   * the account still exists and the person hits it again when they have network.
   *
   * That is why refusal is the default behavior. It is a deliberate trade-off,
   * to be changed only knowing what is traded.
   *
   * With other devices in the account, `device` leaves no channel at all: only
   * this device leaves the account's list. See `conta/accountDeletion.ts`.
   *
   * @throws if any channel is left unsaid, or if the device list did not come.
   */
  async prepare(scope: DeletionScope): Promise<void> {
    if (this.leftThisDevice) return
    if (!this.#port.open()) {
      // No identity in memory: no list to read. What the vault still holds counts as stuck.
      const stuck = await this.leaveAllChannels()
      if (stuck.length > 0) throw new Error("could not leave every channel, account kept", { cause: { canais: stuck.length } })
      return
    }
    // The server closes this device as it leaves the list: that is not news from another device.
    this.leftThisDevice = true
    let ended: boolean
    try {
      ended = await prepareDeletion(this.#port.host(), scope)
    } catch (error) {
      this.leftThisDevice = false
      throw error
    }
    // Only when the account ends: with another device still in use the server must keep it.
    if (ended) await this.#port.askServerToForget()
  }

  /** Throws what would refuse `prepareAccountDeletion`, and changes nothing: for whoever has work to do before it. */
  async check(scope: DeletionScope): Promise<void> {
    if (this.leftThisDevice || !this.#port.open()) return
    await checkDeletion(this.#port.host(), scope)
  }
}
