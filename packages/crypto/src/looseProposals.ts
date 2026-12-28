import type { ClientState, GroupState, MLSMessage } from "ts-mls"

/**
 * Loose MLS proposals: refused on arrival, and emptied from states that hold one (1.4.20, G-1).
 *
 * MLS lets a member, or an outsider with its own key, send a proposal on its own, and
 * whoever commits next must include it. No Orwell client ever sent one: every add and
 * remove travels by value inside its commit. ts-mls stored each one that arrived, and
 * then:
 *
 *  - refused every application message while one was stored, so the channel was mute;
 *  - put it in our next commit. One that cannot apply made every commit throw (nobody
 *    could be removed), and one that can apply seated a stranger, or removed the founder,
 *    in the name of an honest member.
 *
 * The state is written to the vault, so reconnecting healed nothing. It is healed on read.
 */
export function isLooseProposal(message: MLSMessage): boolean {
  if (message.wireformat === "mls_private_message") return message.privateMessage.contentType === "proposal"
  if (message.wireformat === "mls_public_message") return message.publicMessage.content.contentType === "proposal"
  return false
}

/**
 * The state with nothing in it that stops this device from sending, except its own removal.
 *
 * Besides stored proposals, a commit that carries a `reinit` suspends the group for good:
 * the RFC expects a successor group, which Orwell does not have. The epoch advances as for
 * any commit, so the group goes on.
 */
export function unblocked<S extends GroupState | ClientState>(state: S): S {
  const suspended = state.groupActiveState.kind === "suspendedPendingReinit"
  if (!suspended && Object.keys(state.unappliedProposals).length === 0) return state
  return { ...state, unappliedProposals: {}, ...(suspended ? { groupActiveState: { kind: "active" as const } } : {}) }
}
