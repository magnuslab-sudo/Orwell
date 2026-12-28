/*
  What the server says of its own past at the handshake: accounts cut before a moment, or
  a server that was started again with nothing. Destructive, and once each.
*/
import { canaisComGrupo } from "../grupos/armazemDeGrupos.js"
import type { VaultContents } from "../vault.js"
import type { SessionEvents } from "./eventos.js"

export interface ServerResetsPort {
  unlocked(): boolean
  contents(): VaultContents
  update(change: (contents: VaultContents) => void): Promise<void>
  flush(): Promise<void>
  /** The session forgets the account, and the vault goes. */
  destroyAccount(): Promise<void>
  forgetAllChannels(): Promise<unknown>
  status(status: SessionEvents["status"]): void
}

export class ServerResets {
  readonly #port: ServerResetsPort

  constructor(port: ServerResetsPort) {
    this.#port = port
  }

  /**
   * The server cut off accounts before a given moment.
   *
   * Clearing the server storage is not enough to end an account: the identity and
   * history live in each person's vault, and a client that reconnects will
   * republish its keys as if nothing happened. This is the real cut, and it does
   * itself: anyone with an identity in the vault before the cutoff loses it.
   *
   * The absence of `identityCreatedAtMinute` counts as before. This applies to all
   * vaults created before this mechanism existed, which is exactly who you want to
   * cut the first time this is used.
   *
   * Destructive and without asking, on purpose: asking someone if they want to
   * keep an account the server no longer recognizes only offers the choice to
   * stay in an app that does not work.
   *
   * @returns whether the identity was marked obsolete and the vault destroyed.
   */
  async accounts(accountsResetAtMinute: number | undefined): Promise<boolean> {
    if (accountsResetAtMinute === undefined) return false
    if (!this.#port.unlocked()) return false

    const nascimento = this.#port.contents().identityCreatedAtMinute
    if (nascimento !== undefined && nascimento >= accountsResetAtMinute) return false

    this.#port.status({
      detail:
        "the earlier accounts are not valid on this server; this one was deleted from this device",
      level: "error",
      code: "identity-obsolete",
      route: "toast",
    })

    await this.#port.destroyAccount()
    return true
  }

  /**
   * Was the server restarted since the last time we were here?
   *
   * If it was, the group state saved on this device lost its counterpart: the
   * channels we think are ours have no history or members the server recognizes,
   * and nothing will decipher again, not messages, not call signaling, which
   * travels inside the group. We drop everything once, automatically, and the
   * account stays.
   *
   * The mark is compared, not just tested: a server that was never restarted sends
   * no field, and a restart older than the one we already know about does not
   * repeat the work.
   */
  async server(resetAtMinute: number | undefined): Promise<void> {
    if (resetAtMinute === undefined) return
    if (!this.#port.unlocked()) return

    const visto = this.#port.contents().serverResetAtMinute
    if (visto !== undefined && visto >= resetAtMinute) return

    const tinhaEstado = canaisComGrupo(this.#port.contents()).length > 0

    await this.#port.update((contents) => {
      contents.serverResetAtMinute = resetAtMinute
    })

    if (!tinhaEstado) {
      await this.#port.flush()
      return
    }

    await this.#port.forgetAllChannels()
    this.#port.status({
      detail:
        "the server was restarted and the old rooms and feeds do not exist now; the account and the profile stay",
      level: "info",
      // The interface says it in the reader's language, by the code (`fraseDoStatus`).
      code: "server-restarted",
      route: "toast",
    })
  }
}
