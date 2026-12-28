/*
  The end of a channel: ours, once the server has the tombstone (H-4), or by whoever may
  delete it. In both the group and the history go from this device, and the person is told.
*/
import type { VaultContents } from "../vault.js"

export interface ChannelEndPort {
  contents(): VaultContents
  update(change: (contents: VaultContents) => void): Promise<void>
  nameOf(channel: string): string
  /** The vault write in course ends. */
  flush(): Promise<void>
  holds(channel: string): boolean
  /** Forget the channel, and leave it at the server for the whole account. */
  leave(channel: string): Promise<void>
  forget(channel: string): Promise<void>
  /** Tell the account's other devices that it left. */
  markLeft(channel: string): Promise<void>
  dropMark(mark: string): void
  tell(channel: string, name: string): void
}

export class ChannelEnd {
  readonly #port: ChannelEndPort

  constructor(port: ChannelEndPort) {
    this.#port = port
  }

  /**
   * The server has our tombstone of this channel (H-4): drop it here too.
   *
   * The mark of the tombstone in `livroPorConfirmar` says so on disk first, so an
   * app that closes in the middle ends the job at its next start (`resume`).
   * The mark goes last.
   */
  async end(channel: string): Promise<void> {
    const ours = (contents: VaultContents): [string, NonNullable<VaultContents["livroPorConfirmar"]>[string]][] =>
      Object.entries(contents.livroPorConfirmar ?? {}).filter(([, act]) => act.channel === channel && act.payload.t === "space.removed")
    await this.#port.update((contents) => {
      for (const [mark, act] of ours(contents)) contents.livroPorConfirmar = { ...contents.livroPorConfirmar, [mark]: { ...act, landed: true } }
    })
    await this.#port.leave(channel)
    await this.#port.markLeft(channel).catch(() => {})
    await this.#port.update((contents) => {
      for (const [mark] of ours(contents)) delete contents.livroPorConfirmar?.[mark]
    })
  }

  /** `end` when nobody waits for it: a receipt that came after its deadline, or a start after a close in the middle. */
  endLater(channel: string): void {
    const name = this.#port.nameOf(channel)
    void this.#port.flush()
      .then(() => this.end(channel))
      .then(() => this.#port.tell(channel, name))
      // The mark stays: the next start tries again.
      .catch(() => {})
  }

  /** At the start of a connection: the channels whose tombstone landed and that are still here. */
  resume(): void {
    for (const [mark, act] of Object.entries(this.#port.contents().livroPorConfirmar ?? {})) {
      if (!act.landed) continue
      if (this.#port.holds(act.channel)) this.endLater(act.channel)
      else this.#port.dropMark(mark)
    }
  }

  /** Whoever may delete this channel deleted it: drop it here too, after the write in course. */
  endedByOther(channel: string): void {
    const nome = this.#port.nameOf(channel)
    void this.#port.flush()
      .then(() => this.#port.forget(channel))
      // The channel ended for everyone: a sibling still waiting for its seat stops waiting.
      .then(() => this.#port.markLeft(channel).catch(() => {}))
      .then(() => {
        // A channel that disappeared silently would be indistinguishable from a crash.
        // Say what happened. Messages do NOT stay: `forgetChannel` just erased this
        // channel's history (`#largarGrupo(canal, true)`). The message lives in the
        // interface catalog (`avisosDoNucleo.channelDeleted`), chosen by `code`; the
        // name goes in `detail`, after the key, because the channel has been forgotten
        // and the interface can no longer read it.
        this.#port.tell(channel, nome)
      })
      .catch(() => {
        // The next connection brings the tomb again: it stays in the channel.
      })
  }
}
