/*
  The authority part of the session's write (`#drenarRegistos`): profile
  authorships, role definitions, and founder and role records. Moved from
  `session.ts` as it was (D9 split, 1.4.11). Each function takes the queue,
  writes it into the vault contents, and returns what the rest of the write
  needs to know.
*/
import { venceCarimbo } from "../dobras.js"
import { fundirCargoAntigo, fundirRepublicacaoAntiga } from "@enclave/protocol"
import { CARGO_ADMIN } from "@enclave/protocol"
import { aplicarAtribuicao, seqDoEmpate, type StoredChatMessage, type VaultContents } from "../vault.js"
import { comSeq } from "./pecasPequenas.js"

/** A founder or role record waiting for the next write. */
export type AutoridadePendente =
  | { channel: string; kind: "founder"; address: string; seq: number; payload: StoredChatMessage["payload"] }
  | { channel: string; kind: "roles"; address: string; roles: string[]; at: number; seq: number; por: string; autoria?: unknown; ef?: number }

/** A profile authorship waiting for the next write. See `autoriasDosPerfis` in vault. */
export interface AutoriaDoPerfilPendente {
  channel: string
  address: string
  u: number
  autoria: unknown
  mural: boolean
}

/** A role definition waiting for the next write. */
export interface CargoPendente {
  channel: string
  role: string
  at: number
  seq: number
  por: string
  payload: StoredChatMessage["payload"]
  /** What the stamp counts as, when it is past the bound (`actStamps.ts`). */
  ef?: number
}

/** What the session knows of a channel's claimant on the server (A-018). */
export interface DonoDoCanal {
  /** The account the server names, `null` when it names nobody, `undefined` when not asked. */
  noServidor(channel: string): string | null | undefined
  /** The claimant, only when the claim provably came before the channel's first use (1.3.38). */
  provado(channel: string): string | undefined
}

/** Whether two `role.define` payloads give the same powers (and the same `removed`). See `seqDoEmpate`. */
export function mesmosPoderes(antes: unknown, depois: unknown): boolean {
  if (antes === undefined) return false
  const a = antes as { powers?: unknown; removed?: unknown }
  const b = depois as { powers?: unknown; removed?: unknown }
  if (Boolean(a.removed) !== Boolean(b.removed)) return false
  const lista = (valor: unknown): Set<unknown> => new Set(Array.isArray(valor) ? valor : [])
  const pa = lista(a.powers)
  const pb = lista(b.powers)
  return pa.size === pb.size && [...pb].every((poder) => pa.has(poder))
}

/** The profile authorships: the most recent version wins, like the directory. */
export function gravarAutoriasDosPerfis(contents: VaultContents, pendentes: readonly AutoriaDoPerfilPendente[]): void {
  for (const { channel, address, u, autoria, mural } of pendentes) {
    const doCanal = contents.autoriasDosPerfis?.[channel] ?? {}
    if (doCanal[address] && doCanal[address].u > u) continue
    doCanal[address] = { u, autoria: structuredClone(autoria), ...(mural ? { mural: true as const } : {}) }
    contents.autoriasDosPerfis = { ...contents.autoriasDosPerfis, [channel]: doCanal }
  }
}

/** The role definitions. */
export function gravarCargos(contents: VaultContents, pendentes: readonly CargoPendente[], agora?: number): void {
  for (const { channel, role, at, seq, por, payload, ef } of pendentes) {
    const doCanal = contents.channelRoles[channel] ?? {}
    const actual = doCanal[role]
    /*
      An old writer (without `rank`) only speaks about what they know: the rank and the
      new powers stay (`fundirCargoAntigo`). And at the same timestamp (republishing
      an action with the original date) the new writer's copy wins,
      whether it arrives first or last.
    */
    const guardado = actual?.payload as Record<string, unknown> | undefined
    // And a 1.3.20 republishing with the original date keeps `votacoes` (`fundirRepublicacaoAntiga`).
    const fundido = fundirCargoAntigo(guardado, fundirRepublicacaoAntiga(guardado, payload as Record<string, unknown>))
    const maisCompleto =
      actual !== undefined &&
      actual.at === at &&
      typeof fundido["rank"] === "number" &&
      typeof (actual.payload as { rank?: unknown }).rank !== "number"
    if (venceCarimbo(actual, { at, seq, ef }, agora) || maisCompleto) {
      // A tie that changes the powers is marked (I1 of the polls-somem review). See `seqDoEmpate`.
      const empateSeq = seqDoEmpate(actual, { at, seq }, !mesmosPoderes(actual?.payload, fundido))
      doCanal[role] = {
        at,
        payload: structuredClone(fundido) as StoredChatMessage["payload"],
        ...comSeq(seq),
        por,
        ...(ef !== undefined ? { ef } : {}),
        ...(empateSeq !== undefined ? { empateSeq } : {}),
      }
    }
    contents.channelRoles[channel] = doCanal
  }
}

/**
 * The founder and role records, then the founder stored before the server
 * named another account, which is not the founder (A-018). Returns the
 * channels whose stored founder was dropped, and those where someone lost the
 * admin role in this write (Explore checks its listing there, 1.4.11).
 */
export function gravarAutoridade(
  contents: VaultContents,
  pendentes: readonly AutoridadePendente[],
  dono: DonoDoCanal,
  canaisComDono: Iterable<string>,
  agora?: number,
): { largados: string[]; semAdmin: Set<string> } {
  const semAdmin = new Set<string>()
  for (const entrada of pendentes) {
    const { channel, address } = entrada
    if (entrada.kind === "founder") {
      const seq = entrada.seq
      /**
       * The first one seen wins, and it is not replaced.
       *
       * The rule used to be "lowest `seq` wins", which looks like server ordering
       * but is not: our own outgoing messages arrive here with `seq` equal to -1,
       * because they never loop back and never get a real number.
       * Lower than any true sequence, so anyone could claim a channel already founded
       * by publishing their own record, and their client would accept it immediately.
       *
       * Not replacing has an assumed cost: two nearly simultaneous records
       * can leave clients with different owners. It is rare, a channel founds once,
       * and it is preferable to a rule that can be fooled by a number that does not mean what it looks like.
       *
       * When the server names the channel's claimant (A-018), only that account
       * founds, and its record replaces a different one stored before we knew.
       */
      const noServidor = dono.noServidor(channel)
      if (typeof noServidor === "string" && address !== noServidor) continue
      const provado = dono.provado(channel)
      if (!contents.channelFounder[channel] || (provado !== undefined && contents.channelFounder[channel].address !== provado)) {
        contents.channelFounder[channel] = { address, seq, payload: structuredClone(entrada.payload) }
      }
    } else {
      /**
       * The entire list, not a change.
       *
       * The new entry takes effect for this person, and the administrator list
       * from the old format stops being read for them, see
       * `rolesFor`. That is what makes removing someone take effect when loading
       * a vault written before roles: summing both lists would resurrect them by the old one.
       */
      // F11: the timestamp of who assigned wins, and `seq` breaks ties.
      const eraAdmin = (contents.channelMemberRoles[channel]?.[address] ?? []).includes(CARGO_ADMIN)
      aplicarAtribuicao(contents, channel, address, entrada.roles, {
        at: entrada.at,
        seq: entrada.seq,
        por: entrada.por,
        ...(entrada.ef !== undefined ? { ef: entrada.ef } : {}),
        ...(entrada.autoria !== undefined ? { autoria: entrada.autoria } : {}),
      }, agora)
      if (eraAdmin && !(contents.channelMemberRoles[channel]?.[address] ?? []).includes(CARGO_ADMIN)) semAdmin.add(channel)
    }
  }
  // Any path may have written it (a live record, the Welcome portrait, anti-entropy).
  // Only when the claim provably came before the channel's first use (1.3.38): see `#donoProvado`.
  const largados: string[] = []
  for (const channel of canaisComDono) {
    const gravado = contents.channelFounder[channel]
    const provado = dono.provado(channel)
    if (provado === undefined || !gravado || gravado.address === provado) continue
    delete contents.channelFounder[channel]
    largados.push(channel)
  }
  return { largados, semAdmin }
}
