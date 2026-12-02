import type { GroupSession } from "@enclave/crypto"
import type { Identity } from "@enclave/protocol"

/*
  Small top-level pieces of the session that more than one module uses (D9
  split, 1.4.0, before stage E13). Moved from `session.ts` as they were.
*/

/**
 * One channel's recovery in `#catchUpChannel`. `aAplicar`: events being applied
 * now (a call from inside one must not wait for it). `retomarNa`: the newer
 * connection that asked this one to hand the channel over when it ends.
 */
export interface EstadoDaRecuperacao {
  repetir: boolean
  promessa: Promise<void>
  geracao: number
  aAplicar: number
  retomarNa: number | null
}

/**
 * The server accepts one commit per epoch per channel and rejects the rest with `stale-epoch`.
 * See `channel.rejected` in the protocol.
 */
export const CAPACIDADE_UM_COMMIT_POR_EPOCA = "commit-per-epoch"

export interface CommitNosso {
  /** The exact bytes that went on the wire: the server stores them unchanged. */
  commit: Uint8Array
  /** The epoch it was assembled on. Only valid while the group is at that epoch. */
  base: bigint
  /** The group after it. */
  session: GroupSession
  /** The Welcome from a join, which only goes out after the commit is accepted. */
  welcome?: { bytes: Uint8Array; recipient: string; device?: string } | undefined
}

export function soltar<T>(relogio: T): T {
  ;(relogio as { unref?: () => void }).unref?.()
  return relogio
}

export function homeserverOf(identity: Identity): string {
  return identity.address.slice(identity.address.indexOf(":") + 1)
}
