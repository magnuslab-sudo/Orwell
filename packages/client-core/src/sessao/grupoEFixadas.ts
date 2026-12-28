import { epochOf, memberAddresses, type GroupSession } from "@enclave/crypto"
import { MAX_PINNED, PinnedMessage, Sobreposicao } from "@enclave/protocol"

/*
  Pure helpers on a channel's group, its members and its pins (D9 split, an E1
  leftover moved in 1.3.42): moved from `session.ts` as they were, re-exported by it.
*/

/** Who was a member of a channel in the last epoch we saw. See `chegouAlguemNovo`. */
export interface MembrosVistos {
  /** Leaves of the tree, which since 0.3.0 are more than people: one per device. */
  folhas: number
  enderecos: Set<string>
}

export function estaRemovido(group: GroupSession): boolean {
  return group.state.groupActiveState.kind === "removedFromGroup"
}

/** Who is in the tree right now. */
export function seenMembers(group: GroupSession): MembrosVistos {
  const leaves = [...memberAddresses(group.state.ratchetTree).values()]
  return { folhas: leaves.length, enderecos: new Set<string>(leaves) }
}

/** Whether the tree gained someone since `before` was read. */
export function someoneJoined(before: MembrosVistos | undefined, group: GroupSession | undefined): boolean {
  return before !== undefined && group !== undefined && chegouAlguemNovo(before, [...memberAddresses(group.state.ratchetTree).values()])
}

export function chegouAlguemNovo(antes: MembrosVistos | undefined, agora: readonly string[]): boolean {
  if (antes === undefined) return true
  if (agora.length > antes.folhas) return true
  return agora.some((quem) => !antes.enderecos.has(quem))
}

/**
 * Is this frame before our slot in the channel?
 *
 * The distinction missing from the deafness count, and in the data since always:
 * the frame declares the epoch it was encrypted in, and we know which we are in.
 *
 * - **Epoch before ours**: it was said before we had a slot. Forward secrecy
 *   guarantees it will not open today or tomorrow. Not a symptom of anything,  *   it is what any used channel has behind it.
 * - **Epoch equal or later**: either it is our echo and momentary junk, or the
 *   channel went on without us. The second is real deafness, and that is what
 *   the count is for.
 *
 * No epoch declared (junk that does not even have a header) answers no: unknown,
 * and clearing by ignorance would silence precisely the case where a hostile
 * relay dumps unreadable frames.
 *
 * Exported to be testable without a full session, like `surdezConfirmada`.
 */
export function anteriorAoNossoLugar(resultado: { session: GroupSession; epochDoFrame?: bigint | undefined }): boolean {
  return resultado.epochDoFrame !== undefined && resultado.epochDoFrame < epochOf(resultado.session)
}

/**
 * The list of pinned messages a `channel.meta` brings, or nothing.
 *
 * **The distinction between `undefined` and `[]` is everything**, and that is
 * why this function exists instead of direct field access. `undefined` means
 * "this record says nothing about pins", what an old client always publishes,
 * and what any rename publishes, and `[]` means "no pins exist", which is how
 * you unpin the last one. Reading the two as the same would unpin everything
 * the first time the sidebar refreshed.
 *
 * Narrowed field by field, and not trusted: the vault stores payloads raw on
 * purpose, and a vault written by a newer version must open here. A malformed
 * entry discards itself, never brings the list, never brings the room.
 *
 * Exported to be testable without a full session, like `surdezConfirmada`.
 */
/**
 * The permission overrides stored in a `channel.meta` or `channel.category`
 * (1.2). Absent or malformed is `undefined`: "none known", which is different
 * from "none exist" (empty list).
 */
export function sobreposicoesDe(payload: unknown): Sobreposicao[] | undefined {
  const bruto = (payload as { perms?: unknown } | undefined)?.perms
  if (bruto === undefined) return undefined
  const lido = Sobreposicao.array().max(16).safeParse(bruto)
  return lido.success ? lido.data : undefined
}

export function fixadasDe(payload: unknown): PinnedMessage[] | undefined {
  const bruto = (payload as { pinned?: unknown } | null | undefined)?.pinned
  if (!Array.isArray(bruto)) return undefined
  const fixadas: PinnedMessage[] = []
  for (const entrada of bruto) {
    const lida = PinnedMessage.safeParse(entrada)
    if (lida.success) fixadas.push(lida.data)
  }
  return fixadas.slice(0, MAX_PINNED)
}
