/*
  Blocking and unblocking a person (phase 3 of the friendship plan). The names in the
  comments (`seat`, `#unseat`, `#acceptWelcome`) are of the session.
*/
import { parseAddress } from "@enclave/protocol"
import type { VaultContents } from "../vault.js"

export interface BlocksPort {
  me(): string
  contents(): VaultContents
  update(change: (contents: VaultContents) => void): Promise<void>
  isBlocked(address: string): boolean
  isFriend(address: string): boolean
  unfriend(address: string): Promise<unknown>
  /** Out of my feed, the end of the tie, and out of their feed: in this order, one at a time. */
  cuts(address: string): readonly (() => Promise<unknown>)[]
  hideFromShownList(address: string): Promise<unknown>
  tellDevices(address: string, blocked: boolean, at: number): void
  failed(error: unknown): void
  resyncWelcomes(): Promise<unknown>
}

export class Blocks {
  readonly #port: BlocksPort

  constructor(port: BlocksPort) {
    this.#port = port
  }

  /**
   * Block someone (phase 3 of the friendship plan, 20/10/2026).
   *
   * Four acts, in this order, and the order is the safeguard:
   *
   *  1. Save to the vault. First, so that nothing that runs after (a
   *     reconciliation, a Welcome arriving, a `repairInvite` in flight) seats
   *     whoever we just blocked: `seat`, `openDirect` and
   *     `#acceptWelcome` read this.
   *  2. Remove them from my feed (`#unseat`). Called here, OUTSIDE any
   *     `#umaDeCadaVez`: the `#unseat` uses the group queue, and entering it from
   *     within another pass would close it on itself (see there).
   *  3. Undo the connection, if one is live, via the direct channel (`friend.remove`). This
   *     puts the fold on both sides into "undone", and an undone connection
   *     is not repaired by anyone. Only if the direct channel is still live: opening a
   *     new direct channel with the blocked person would be the opposite of what was asked.
   *  4. Leave their feed (`member.left`, via `leaveChannel`), as
   *     `unfriend` does.
   *
   * From 2 onwards, the network can fail, and the block still holds: the filter
   * for what comes in is local and already in place. What was left undone,
   * reconciliation does on the next connection (`#reconciliarAmizades`).
   *
   * What it does NOT do: erase history, leave shared rooms, or tell them
   * they were blocked. On their end they see a friendship undone, which is what it is.
   */
  async block(address: string): Promise<void> {
    if (address === this.#port.me()) throw new Error("you cannot block yourself")
    try {
      if (parseAddress(address).sigil !== "@") throw new Error("not an account")
    } catch {
      throw new Error("that is not an account address")
    }
    /*
      The time is that of this gesture, not of an earlier block that the vault still
      has (phase 5): between devices the most recent timestamp wins, and a block
      redone with the old time would lose against an unblock done meanwhile on
      the other device.
    */
    const marca = Math.max(Date.now(), (this.#port.contents().desbloqueados?.[address] ?? 0) + 1)
    await this.#port.update((contents) => {
      contents.blocked = { ...contents.blocked, [address]: marca }
      if (contents.desbloqueados?.[address] !== undefined) {
        const { [address]: _desbloqueado, ...outros } = contents.desbloqueados
        contents.desbloqueados = outros
      }
    })
    // To the account's other devices: the filter for what comes in now applies there too.
    this.#port.tellDevices(address, true, marca)
    const falhas: unknown[] = []
    for (const cut of this.#port.cuts(address)) await cut().catch((erro: unknown) => falhas.push(erro))
    await this.#port.hideFromShownList(address).catch(() => {})
    for (const erro of falhas) this.#port.failed(erro)
  }

  /**
   * Unblock: erase the mark and ask for Welcomes again.
   *
   * Welcomes that arrived during the block were ignored without being marked dead
   * (`#acceptWelcome`), and the server delivers them again on request. The friendship
   * does not restore by itself: the block undid it, and restoring it is a new
   * request from one of the two.
   *
   * **And if the removal never left?** Without a live direct channel, the block had no way
   * to send the `friend.remove`, and the fold stays "friends". Erasing the
   * mark would let the next reconciliation give them back their seat in my feed: an
   * unblock that restored the friendship by itself (phase 3 review). So,
   * in that case, we undo the friendship here for real (`unfriend`, which opens a
   * direct channel if needed), before asking for Welcomes.
   */
  async unblock(address: string): Promise<void> {
    if (!this.#port.isBlocked(address)) return
    // The block time, to restore it as it was if the unblock fails.
    const bloqueadoEm = this.#port.contents().blocked?.[address] ?? Date.now()
    // The unblock mark, for merging between devices (phase 5): above the block.
    const desbloqueadoEm = Math.max(Date.now(), bloqueadoEm + 1)
    await this.#port.update((contents) => {
      if (contents.blocked) delete contents.blocked[address]
      contents.desbloqueados = { ...contents.desbloqueados, [address]: desbloqueadoEm }
    })
    if (this.#port.isFriend(address)) {
      /*
        Without network the removal does not go out, and the mark is already erased: the
        next reconciliation would seat them again (core review). Restore the mark and
        say: unblock stays undone until there is a connection to do it right.
      */
      try {
        await this.#port.unfriend(address)
      } catch (erro) {
        await this.#port.update((contents) => {
          contents.blocked = { ...contents.blocked, [address]: bloqueadoEm }
          if (contents.desbloqueados?.[address] !== undefined) {
            const { [address]: _desbloqueado, ...outros } = contents.desbloqueados
            contents.desbloqueados = outros
          }
        })
        throw erro
      }
    }
    // Only after the unblock takes effect here: one that failed above is not told to anyone.
    this.#port.tellDevices(address, false, desbloqueadoEm)
    // Without network, the request does not go out; the server delivers pending
    // Welcomes on each handshake, so the next connection will bring them anyway.
    await this.#port.resyncWelcomes().catch(() => {})
  }
}
