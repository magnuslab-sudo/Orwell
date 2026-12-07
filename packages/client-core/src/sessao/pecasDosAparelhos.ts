import type { decodeKeyPackage } from "@enclave/crypto"
import type { DeviceManifest } from "@enclave/protocol"
import { isLoopbackHost } from "../ligacoes.js"

/*
  Top-level pieces of the session that the devices path (stage E11) and the
  rest of the session share (D9 split, 1.4.0). Moved from `session.ts` as they
  were; `session.ts` re-exports `AparelhoSemChaves`, so nothing that imports it
  changes.
*/

/** A commit from a single operation, which is what all of them produce today. */
export function umSoCommit(commits: Uint8Array[]): Uint8Array {
  const [commit, ...resto] = commits
  // The form is still a list (see `removeMembers`), but applying only after the
  // echo needs a verdict per commit. An operation with two commits has to learn
  // to wait for both before reaching here.
  if (!commit || resto.length > 0) throw new Error("uma operação com mais de um commit não sabe ainda esperar pelos veredictos")
  return commit
}

/**
 * The account is already in the tree and missing a device whose key package
 * the server does not have. Raised by `#invite` and caught by `repairInvite`,
 * which tells it apart from "the account has no keys" (transient, races with
 * pool publication) because this one is not transient: the missing device may
 * never connect again, and retrying on each connection, per friend, with three
 * attempts and three seconds' wait, was the cost of having it in the manifest.
 */
export class AparelhoSemChaves extends Error {
  /** The devices the claim named and the server had no key package for (1.3.26). Empty when unknown. */
  readonly aparelhos: readonly string[]
  constructor(address: string, aparelhos: readonly string[] = []) {
    // Same key as the case where the account has no keys: for the reader, what to
    // do is the same (the person opens the app). The address goes in `cause`, never
    // in the message.
    super("that person has no invite keys", { cause: { address, aparelho: true } })
    this.name = "AparelhoSemChaves"
    this.aparelhos = aparelhos
  }
}

/**
 * Key packages claimed from the server and already verified, waiting for a commit.
 *
 * Exists so `#reseat` can claim before removing: see there, and see
 * `#reclamarPacotes`.
 */
export interface PacotesReclamados {
  manifesto: DeviceManifest | null
  pacotes: { deviceKey: string; pacote: ReturnType<typeof decodeKeyPackage> }[]
}

/** The gateway of a server by name. Plain ws only for loopback development; everything else must be TLS. */
export function gatewayUrlDe(host: string): string {
  const scheme = isLoopbackHost(host) ? "ws" : "wss"
  return `${scheme}://${host}/_enclave/gateway`
}
