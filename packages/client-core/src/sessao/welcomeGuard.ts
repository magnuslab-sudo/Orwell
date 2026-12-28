/*
  May this Welcome take the place of what this device has in the channel? (1.4.20, G-2)

  A Welcome opens for whoever holds the key package, and the MLS library checks that its
  group is coherent, never that it is the SAME group: the group id is a name anyone can give
  a new group. So a member of a community, someone removed from it, or the server itself,
  could build a group with the channel's id, invite one person to it, and from then on read
  what that person wrote there.

  What a real Welcome for a channel we hold looks like, in every version since 1.4.5:
   - a new seat (`#reseat`): somebody removes our leaf and adds it again, two commits that
     reach us before the Welcome. If we hear the channel, we saw our own removal. If we are
     deaf, we saw commits we could not apply;
   - a channel made again by whoever founded it, after losing its state;
   - a direct conversation made again by the other side.
  Anything else waits (`hold`), and is asked again when one of these shows up.

  What this does not stop: a member who altered the app, or the server, can store frames
  nobody can open and make a device believe the channel went on. A device that no longer
  hears a channel has no keys to check that with, and asking for a proof would leave it deaf
  for ever. The Welcome must still be signed by an account it knew, or the person is told.

  Pure, so every order of arrival can be tested. The session gathers the facts.
*/

export type WelcomeVerdict =
  /** Take it. */
  | "adopt"
  /** Take it, and tell the person: nobody this device knew signed it. */
  | "adopt-and-tell"
  /** Not now. Kept whole, key package included, until the facts change. */
  | "hold"
  /** Never. */
  | "refuse"

export interface WelcomeFacts {
  me: string
  /** The account of the leaf that signed the Welcome. */
  signer: string
  /** The signing device is one its account revoked. */
  signerRevoked: boolean
  /** The accounts in the group the Welcome opens. */
  accounts: ReadonlySet<string>
  /** The Welcome's epoch. */
  epoch: bigint
  /** The other side, when the channel is a direct conversation. */
  directWith: string | null
  /** Whose channel it is, as this device recorded it: the feed's owner or the founder. */
  owner: string | null
  /** The channel is a feed, where nobody but the owner gives seats. */
  feed: boolean
  /** The group this device holds, or `null` without one. */
  held: {
    epoch: bigint
    /** The accounts in its tree. */
    accounts: ReadonlySet<string>
    /** A commit we verified removed our leaf. */
    removed: boolean
    /** Whose commit that was; `null` when this device no longer knows. */
    removedBy: string | null
    /** The highest epoch the channel is known to have reached; see `noteMovedPast`. */
    movedTo: bigint | null
  } | null
}

export function judgeWelcome(facts: WelcomeFacts): WelcomeVerdict {
  const { me, signer, accounts, directWith, owner, held } = facts
  if (facts.signerRevoked) return "refuse"

  // A direct conversation has two accounts, on the first entry as on any other.
  if (directWith !== null) {
    if (signer !== me && signer !== directWith) return "refuse"
    for (const account of accounts) if (account !== me && account !== directWith) return "refuse"
    return "adopt"
  }
  // Somebody's feed without that person in it is not their feed.
  if (facts.feed && owner !== null && !accounts.has(owner)) return "refuse"

  // A first entry is an invitation like any other: the person sees who is there.
  if (held === null) return "adopt"
  if (signer === me || signer === owner) return "adopt"

  if (held.removed) {
    const expected = held.removedBy === null ? held.accounts.has(signer) : held.removedBy === signer
    // Held, and not refused: when the grace ends the group is dropped, and this is a new invitation.
    return expected ? "adopt" : "hold"
  }

  const movedPastUs = held.movedTo !== null && held.movedTo > held.epoch
  if (!movedPastUs || facts.epoch <= held.epoch) return "hold"
  /*
    The channel went on without us. Somebody we knew: the repair, as always. Somebody we did
    not know: it can be a member who joined after we went deaf, and refusing would leave this
    device deaf for ever while the others spend its key packages. So it is taken and said.
  */
  return held.accounts.has(signer) ? "adopt" : "adopt-and-tell"
}

/** Records that the channel reached `epoch`. Returns whether that is news. */
export function noteMovedPast(contents: { epochsSeen?: Record<string, number> }, channel: string, epoch: bigint): boolean {
  const seen = Number(epoch)
  // No honest group gets near the last safe integer, and the server does not read past it either.
  if (seen >= Number.MAX_SAFE_INTEGER || (contents.epochsSeen?.[channel] ?? -1) >= seen) return false
  contents.epochsSeen = { ...contents.epochsSeen, [channel]: seen }
  return true
}

/** A later frame of the channel opened in our epoch: it did not go on without us, whatever a frame said. */
export function noteStillHere(contents: { epochsSeen?: Record<string, number> }, channel: string): void {
  if (contents.epochsSeen?.[channel] !== undefined) delete contents.epochsSeen[channel]
}

export interface HeldWelcome {
  /** The account that signed it. */
  signer: string
  welcome: Uint8Array
  seq: number
  minute: number | undefined
}

/** Welcomes waiting for a reason, per channel. In memory: the server sends again what was never resolved. */
export class HeldWelcomes {
  /** Per channel and signer: someone who floods it only loses their own older ones. */
  static readonly MAX = 8
  /** Per channel, all signers together. */
  static readonly MAX_PER_CHANNEL = 64
  readonly #held = new Map<string, HeldWelcome[]>()

  /** `false` if this one was already waiting. */
  add(channel: string, item: HeldWelcome): boolean {
    const list = this.#held.get(channel) ?? []
    if (list.some((other) => other.seq === item.seq && sameBytes(other.welcome, item.welcome))) return false
    const own = list.filter((other) => other.signer === item.signer)
    const kept = own.length >= HeldWelcomes.MAX ? list.filter((other) => other !== own[0]) : list
    this.#held.set(channel, [...kept, item].slice(-HeldWelcomes.MAX_PER_CHANNEL))
    return true
  }

  /** What waits for this channel, oldest first. It stays here until `drop`. */
  of(channel: string): readonly HeldWelcome[] {
    return this.#held.get(channel) ?? []
  }

  /** One that got its verdict, or, without `welcome`, all of the channel's. */
  drop(channel: string, welcome?: Uint8Array): void {
    const rest = welcome ? (this.#held.get(channel) ?? []).filter((other) => !sameBytes(other.welcome, welcome)) : []
    if (rest.length > 0) this.#held.set(channel, rest)
    else this.#held.delete(channel)
  }

  clear(): void {
    this.#held.clear()
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}
