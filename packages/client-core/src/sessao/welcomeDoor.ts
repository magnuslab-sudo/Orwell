/*
  The door of a Welcome (1.4.20): who may put this device in a group, asked with this
  device's own records, and the Welcomes that wait for a reason. The rule is in
  `welcomeGuard.ts`; here are the facts it needs and the queue.
*/
import { epochOf, memberAccountKey, memberAddresses, type GroupSession, type WelcomeSigner } from "@enclave/crypto"
import { moradaDirecta, temChaveDeConta, toBase64, type Identity, type UserAddress } from "@enclave/protocol"
import { estaRevogado } from "../revogacao.js"
import type { VaultContents } from "../vault.js"
import { estaRemovido } from "./grupoEFixadas.js"
import { HeldWelcomes, judgeWelcome, noteMovedPast, type HeldWelcome, type WelcomeVerdict } from "./welcomeGuard.js"

export interface WelcomeDoorPort {
  contents(): VaultContents
  me(): Identity
  group(channel: string): GroupSession | undefined
  /** A voice group of the public room: it opens to anyone. */
  isVoiceOfRoom(channel: string): boolean
  card(channel: string): { tipo: string; dono?: string | undefined; par?: string | undefined }
  /** Whose feed has this address, as far as this device can tell. */
  feedOwner(channel: string): string | null
  founder(channel: string): string | null
  log(channel: string, detail: string): void
  /** Read the channel once: what explains a Welcome may be there. */
  readChannel(channel: string): void
  accept(channel: string, item: HeldWelcome): Promise<void>
  saveSoon(): void
}

export class WelcomeDoor {
  /** Welcomes for a channel we hold that nothing explains yet. */
  readonly #held = new HeldWelcomes()
  /** Whose verified commit removed us, for the Welcome of a new seat that follows it. */
  readonly #removedBy = new Map<string, string>()
  readonly #port: WelcomeDoorPort

  constructor(port: WelcomeDoorPort) {
    this.#port = port
  }

  clear(): void {
    this.#held.clear()
    this.#removedBy.clear()
  }

  /** The channel goes from this device. */
  forget(channel: string): void {
    this.#held.drop(channel)
    this.#removedBy.delete(channel)
  }

  waiting(channel: string): readonly HeldWelcome[] {
    return this.#held.of(channel)
  }

  /** This Welcome waits no more. */
  drop(channel: string, welcome: Uint8Array): void {
    this.#held.drop(channel, welcome)
  }

  removed(channel: string, by: string): void {
    this.#removedBy.set(channel, by)
  }

  /** A new group took the place of the one we were removed from. */
  seated(channel: string): void {
    this.#removedBy.delete(channel)
  }

  /** The facts of `judgeWelcome`, from this device's own records and never from the Welcome's snapshot. */
  judge(channel: string, session: GroupSession, signer: WelcomeSigner): WelcomeVerdict {
    // A voice group of the public room opens to anyone, for the time of a call.
    if (this.#port.isVoiceOfRoom(channel)) return "adopt"
    const ours = this.#port.group(channel)
    const accountsOf = (group: GroupSession): Set<string> => new Set([...memberAddresses(group.state.ratchetTree).values()].map(String))
    const accounts = accountsOf(session)
    const card = this.#port.card(channel)
    const feedOwner = card.tipo === "mural" ? (card.dono ?? null) : this.#port.feedOwner(channel)
    const seen = this.#port.contents().epochsSeen?.[channel]
    return judgeWelcome({
      me: this.#port.me().address,
      signer: signer.address,
      signerRevoked: estaRevogado(this.#port.contents(), signer.address, toBase64(signer.deviceKey)),
      accounts,
      epoch: epochOf(session),
      directWith: card.tipo === "directa" ? (card.par ?? null) : ours ? null : this.#directAddressAmong(channel, session, accounts),
      owner: feedOwner ?? this.#port.founder(channel),
      feed: feedOwner !== null,
      held: ours
        ? {
            epoch: epochOf(ours),
            accounts: accountsOf(ours),
            removed: estaRemovido(ours),
            removedBy: this.#removedBy.get(channel) ?? null,
            movedTo: seen === undefined ? null : BigInt(seen),
          }
        : null,
    })
  }

  /**
   * With which of these accounts this address is a direct conversation, or `null`.
   *
   * `#deduzirFicha` asks this of a group of two; here a third account is exactly what is
   * looked for. A direct has two accounts, so a big tree is not worth its key exchanges.
   */
  #directAddressAmong(channel: string, session: GroupSession, accounts: ReadonlySet<string>): string | null {
    const identity = this.#port.me()
    if (!temChaveDeConta(identity) || accounts.size > 64) return null
    for (const account of accounts) {
      if (account === identity.address) continue
      const key = memberAccountKey(session, account as UserAddress)
      try {
        if (key && moradaDirecta(identity.signingPrivateKey, key, identity.address, account) === channel) return account
      } catch {
        // Not the key of that address: no direct conversation with it.
      }
    }
    return null
  }

  /** Keeps a Welcome that nothing explains, and reads the channel once for the reason. */
  hold(channel: string, item: HeldWelcome): void {
    if (!this.#held.add(channel, item)) return
    this.#port.log(channel, `${channel}: a Welcome from ${item.signer} waits, this device still holds the channel`)
    this.#port.readChannel(channel)
  }

  /** Something changed in this channel: ask again about the Welcomes that wait for it. */
  retry(channel: string, waiting = this.#held.of(channel)): void {
    if (waiting.length === 0) return
    void (async () => {
      for (const item of waiting) await this.#port.accept(channel, item)
    })().catch(() => {})
  }

  /** The channel is past our epoch, by a stored commit or message we could not open, or by the server's refusal of ours. */
  noteMovedPast(channel: string, epoch: bigint | undefined): void {
    const ours = this.#port.group(channel)
    if (epoch === undefined || !ours || epoch <= epochOf(ours)) return
    if (!noteMovedPast(this.#port.contents(), channel, epoch)) return
    this.#port.saveSoon()
    this.retry(channel)
  }
}
