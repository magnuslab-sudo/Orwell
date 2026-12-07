/*
  Resolved Welcomes for `welcome.resync`, and the three errors of the commit and
  receive paths (moved from `session.ts` as they were, 1.4.7). Pure.
*/
import type { VaultContents } from "../vault.js"
import { AparelhoSemChaves } from "./pecasDosAparelhos.js"

/** The `skip` of `welcome.resync` holds at most this many Welcomes, the newest. The protocol allows 1000. */
export const WELCOMES_RESOLVIDOS_MAX = 1000

/** Notes a Welcome as resolved (opened or dead), for the `skip` of `welcome.resync` (A-003). */
export function marcarWelcomeResolvido(contents: VaultContents, channel: string, seq: number): void {
  if (seq < 0) return
  const entrada = `${channel}|${seq}`
  const lista = contents.welcomesResolvidos ?? []
  if (lista.includes(entrada)) return
  contents.welcomesResolvidos = [...lista, entrada].slice(-WELCOMES_RESOLVIDOS_MAX)
}

/** The `skip` of `welcome.resync`, read from `welcomesResolvidos`. */
export function welcomesASaltar(contents: VaultContents): { channel: string; seq: number }[] {
  const saltar: { channel: string; seq: number }[] = []
  for (const entrada of contents.welcomesResolvidos ?? []) {
    const corte = entrada.lastIndexOf("|")
    const channel = entrada.slice(0, corte)
    const seq = Number(entrada.slice(corte + 1))
    if (corte > 0 && channel.length <= 512 && Number.isInteger(seq) && seq >= 0) saltar.push({ channel, seq })
  }
  return saltar
}

/**
 * A frame from an epoch ahead of ours: the channel moved and we are missing the commit.
 *
 * `receive` does not throw for this, it returns `ignored`, like for junk, and so recovery took it as read and passed the anchor over it. It is the same recoverable rejection as an app that crashes, and that is how we treat it: the anchor stays before it and we go fetch what we need from there.
 */
export class BuracoDeEpoca extends Error {
  constructor(
    readonly epocaDoFrame: bigint,
    readonly epocaDoGrupo: bigint,
  ) {
    super(`frame na epoch ${epocaDoFrame}, grupo na ${epocaDoGrupo}`)
  }
}

/** The server rejected one of our commits: the epoch it was assembled on has passed. */
export class CommitRecusado extends Error {
  constructor(
    readonly base: bigint,
    readonly epocaDoCanal: number | undefined,
  ) {
    super(`o servidor recusou o commit sobre a epoch ${base}: o canal já vai na ${epocaDoCanal ?? "?"}`)
  }
}

/** The `stale-epoch` rejection reaches the one waiting for the receipt. See `#onFrame`. */
/** The server rejected a commit or banner from us because we did not announce the capability. */
export class AtualizacaoExigida extends Error {
  constructor() {
    super("o servidor exige commit-after-echo a esta ligação")
  }
}

/** "that person has no invite keys" for the whole account, not a device (`AparelhoSemChaves`). */
export function semChavesDoOutroLado(erro: unknown): boolean {
  return !(erro instanceof AparelhoSemChaves) && erro instanceof Error && erro.message === "that person has no invite keys"
}
