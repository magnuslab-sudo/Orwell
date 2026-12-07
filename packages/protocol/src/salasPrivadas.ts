import type { AcessoDoFilho, FilhoMeta } from "./filho.js"
import { stampWithinDeviceBound } from "./stamps.js"
import type { ItemRelatado } from "./autoria.js"
import {
  alturaDe,
  alturaDoCargo,
  CARGO_ADMIN,
  CARGO_TODOS,
  type EstadoDePermissoes,
  mandaNosCargos,
  permissoesEm,
} from "./permissoes.js"

/**
 * Private rooms (1.4.0), the pure rules.
 *
 * A private room is a CHILD channel: its own MLS group, with an opaque address
 * (`moradaDeSala`), whose members are only the accounts entitled to see it. The
 * parent community carries nothing about it. The child carries its link to the
 * parent and its access list (`filho.meta`, see `filho.ts`).
 *
 * **Authority is the parent's.** The child stores only the access list. Every
 * question "who is entitled", "who may change the list", "who may write" is
 * answered with the PARENT's permission state, by each receiver, fail-closed.
 *
 * **Who sees a private room** (decision D12, corrected by the owner on 2026-12-01):
 * - the parent's founder, always;
 * - holders of the built-in `admin`, always;
 * - holders of a role that THIS room's access list names;
 * - people this room's access list names.
 * No other power or role sees every private room. A moderator role sees a room
 * only when the room grants that role, as a Discord channel override does.
 *
 * Everything here is a pure function, shared by the sender (which leaves it adds
 * or removes) and the receiver (which writes and which commits it accepts).
 */

/**
 * "orwell-salas-privadas-v1", in the private use range, after
 * `EXTENSAO_PERFIS_A_PEDIDO` (0xf0f2).
 *
 * Never travels as an extension: it is only DECLARED in the leaf's capabilities.
 * It means "this client reads `filho.meta` and `filho.copia`, and applies the
 * rules of this module". A leaf that does not declare it is never added to a
 * child group: a 1.3.x client never sees a private room, and never sees a payload
 * kind it does not know (no deafness, no repair that wipes history).
 */
export const EXTENSAO_SALAS_PRIVADAS = 0xf0f3

/** The answer to "is this account entitled", with the fail-closed third case. */
export type Direito = "sim" | "nao" | "por-saber"

/**
 * Whether `address` may see the child with this access list, by the parent's state.
 *
 * `membroDoPai`: whether the account is a current member of the parent (has a
 * leaf in the parent's tree). A person who left or was expelled from the
 * community loses every private room of it, whatever the list says.
 *
 * `por-saber` when the parent's founder is not known on this device (the 1.3.38
 * rule): nothing is granted and NOTHING is removed. The caller holds the child's
 * traffic until the parent state arrives.
 */
export function direitoAoFilho(
  estado: EstadoDePermissoes,
  address: string,
  acesso: AcessoDoFilho | undefined,
  membroDoPai: boolean,
): Direito {
  if (estado.fundador === null) return "por-saber"
  if (!membroDoPai) return "nao"
  if (mandaNosCargos(estado, address)) return "sim"
  if (!acesso) return "nao"
  if (acesso.members.includes(address)) return "sim"
  const cargos = estado.cargosDe(address)
  // A deleted role grants nothing, as in `permissoesEm`. `@todos` and `admin` in a
  // list mean nothing extra: `admin` is always in, and `@todos` would make the
  // room public, which is opening it (a different gesture, `abrirSala`).
  for (const role of acesso.roles) {
    if (role === CARGO_TODOS || role === CARGO_ADMIN) continue
    if (cargos.includes(role) && estado.cargo(role) !== undefined) return "sim"
  }
  return "nao"
}

/**
 * Whether `actor` may write this `filho.meta`: create the private room, change its
 * access list, or delete it.
 *
 * - Founder and `admin`: yes.
 * - No known founder: nobody.
 * - Others: `gerirsalas` in the parent (channel-wide), AND entitled to the room
 *   as it stands (`antes`; a manager cannot change a room it cannot see), AND
 *   each role added or removed is below the actor, AND each person added or
 *   removed is below the actor. You cannot hand out what is above you, and you
 *   cannot lock out someone above you.
 */
export function podeDefinirAcesso(
  estado: EstadoDePermissoes,
  actor: string,
  antes: AcessoDoFilho | undefined,
  depois: AcessoDoFilho,
  membroDoPai = true,
): boolean {
  if (estado.fundador === null) return false
  if (mandaNosCargos(estado, actor)) return true
  if (!permissoesEm(estado, actor).includes("gerirsalas")) return false
  if (antes && direitoAoFilho(estado, actor, antes, membroDoPai) !== "sim") return false
  const altura = alturaDe(estado, actor)
  const mudou = <T>(a: readonly T[], b: readonly T[]): T[] => {
    const sa = new Set(a)
    const sb = new Set(b)
    return [...new Set([...a, ...b])].filter((x) => sa.has(x) !== sb.has(x))
  }
  for (const role of mudou(antes?.roles ?? [], depois.roles)) {
    if (role === CARGO_ADMIN) return false
    if (role !== CARGO_TODOS && alturaDoCargo(estado, role) >= altura) return false
  }
  for (const pessoa of mudou(antes?.members ?? [], depois.members)) {
    if (pessoa === actor) continue
    if (alturaDe(estado, pessoa) >= altura) return false
  }
  return true
}

/** A stored `filho.meta`, as the vault keeps it. */
export interface FilhoGuardado {
  meta: FilhoMeta
  autor: string
  seq: number
}

/**
 * The `filho.meta` to keep, given the stored one and a proposed one that already
 * passed `podeDefinirAcesso` (`pode`).
 *
 * - Not allowed: the stored one stays.
 * - Another parent: refused. A child belongs to one community for life; letting
 *   the link move would let any member re-parent a room under a community where
 *   they are founder.
 * - Newer stamp wins. Same stamp: the stored one stays (a replay changes nothing).
 * - A tombstone absorbs: once `removed`, an older live record never revives it.
 * - A stamp more than `DEVICE_STAMP_AHEAD_MAX_MS` (a day) past this device's clock
 *   (`agora`) is refused, and a stored one past it no longer wins: a far-future
 *   `updatedAt` froze the room's access for ever, its author included in it
 *   (1.4.7, U4). `filho.meta` has no server time, so the bound is the receiving
 *   device's clock.
 */
export function acessoAGuardar(
  guardado: FilhoGuardado | undefined,
  proposto: FilhoGuardado,
  pode: boolean,
  agora = Date.now(),
): FilhoGuardado | undefined {
  if (!pode) return guardado
  if (!stampWithinDeviceBound(proposto.meta.updatedAt, agora)) return guardado
  if (!guardado) return proposto
  if (guardado.meta.parent !== proposto.meta.parent) return guardado
  if (proposto.meta.updatedAt <= guardado.meta.updatedAt && stampWithinDeviceBound(guardado.meta.updatedAt, agora)) return guardado
  return proposto
}

/** A leaf of the child's tree: the account and the device key (base64url). */
export interface FolhaDoFilho {
  address: string
  aparelho: string
  /** Whether the leaf declares `EXTENSAO_SALAS_PRIVADAS`. Absent: not known, never removed for it. */
  declara?: boolean
}

/** A device of an account's manifest, with whether its key package declares the capability. */
export interface AparelhoDoFilho {
  aparelho: string
  /** `declaraSalasPrivadas(keyPackage)`; `undefined` when not known yet (no key package seen). */
  declara: boolean | undefined
}

export interface PlanoDeMembros {
  /** Accounts to seat, with the devices to add (only capable devices). */
  sentar: { address: string; aparelhos: string[] }[]
  /** Leaves to remove. */
  tirar: FolhaDoFilho[]
  /** Entitled accounts with at least one device that cannot join (an old version). For the "N people need to update" line, shown only to managers. */
  porActualizar: string[]
  /** The parent state is not known: the plan is empty and nothing may be removed. */
  porSaber: boolean
}

/**
 * Who to add to and remove from a child, from the parent's state. The core runs
 * it on every parent change that can move entitlement (a `role.assign`, a
 * `role.define` tombstone, a join, a leave, an expulsion) and on every
 * `filho.meta`.
 *
 * - `membrosDoPai`: the accounts with a leaf in the parent.
 * - `folhas`: the child's current leaves.
 * - `aparelhosDe(address)`: the account's manifest devices; `undefined` when the
 *   manifest is not known yet (the account is skipped, not removed).
 *
 * Devices that do not declare the capability are never added. A known device
 * that does not declare it puts the account in `porActualizar`; its capable
 * siblings are still seated.
 */
export function planoDeMembros(entrada: {
  estado: EstadoDePermissoes
  acesso: AcessoDoFilho | undefined
  removido?: boolean
  membrosDoPai: ReadonlySet<string>
  folhas: readonly FolhaDoFilho[]
  aparelhosDe: (address: string) => readonly AparelhoDoFilho[] | undefined
}): PlanoDeMembros {
  const { estado, acesso, membrosDoPai, folhas, aparelhosDe } = entrada
  const vazio: PlanoDeMembros = { sentar: [], tirar: [], porActualizar: [], porSaber: false }
  if (estado.fundador === null) return { ...vazio, porSaber: true }
  const direito = (address: string): Direito =>
    entrada.removido
      ? membrosDoPai.has(address) && mandaNosCargos(estado, address)
        ? "sim"
        : "nao"
      : direitoAoFilho(estado, address, acesso, membrosDoPai.has(address))
  // An account that is not entitled, or a leaf that cannot read a child (an old version
  // added by an altered member): both leave. See `adicoesIndevidas`.
  const tirar = folhas
    .filter((folha) => direito(folha.address) === "nao" || folha.declara === false)
    .map(({ address, aparelho }) => ({ address, aparelho }))
  // A deleted room keeps nobody but the managers until the group is dropped:
  // removing every leaf is impossible in MLS (a member cannot remove itself).
  const sentados = new Map<string, Set<string>>()
  for (const folha of folhas) {
    const lista = sentados.get(folha.address) ?? new Set<string>()
    lista.add(folha.aparelho)
    sentados.set(folha.address, lista)
  }
  const sentar: PlanoDeMembros["sentar"] = []
  const porActualizar: string[] = []
  for (const address of [...membrosDoPai].sort()) {
    if (entrada.removido || direito(address) !== "sim") continue
    const aparelhos = aparelhosDe(address)
    if (!aparelhos) continue
    const ja = sentados.get(address) ?? new Set<string>()
    const capazes = aparelhos.filter((a) => a.declara === true && !ja.has(a.aparelho)).map((a) => a.aparelho)
    if (aparelhos.some((a) => a.declara === false)) porActualizar.push(address)
    if (capazes.length > 0) sentar.push({ address, aparelhos: capazes })
  }
  return { sentar, tirar, porActualizar, porSaber: false }
}

/**
 * The step between two honest members acting on the same membership change. The
 * lowest online member of the child acts at once; the next waits one step and
 * acts only if the change is still due; and so on.
 */
export const PASSO_DA_ACCAO_MS = 3_000

/** How many members of the child stand in the queue. Past this, nobody else adds load. */
export const FILA_DA_ACCAO_MAX = 10

/**
 * The removal latency bound, as written in the threat model.
 *
 * WRITES of an account that lost access are dropped by every honest receiver at
 * once, from the parent state (`escritaNoFilhoRecusada`). READING ends at the
 * Remove commit. With at least one honest child member online that has the
 * parent change, that commit is made no later than `PASSO × (FILA - 1)` after the
 * change reaches it, plus delivery. With nobody of the child online, the commit
 * waits for the first one to come back. This is the bound, and it is not better.
 */
export const LIMITE_DE_REMOCAO_MS = PASSO_DA_ACCAO_MS * (FILA_DA_ACCAO_MAX - 1)

/**
 * How long this device waits before acting on a membership change of the child.
 * `online`: the child members believed online (any order). `null`: this device
 * is past the queue and does not act.
 */
export function esperaDaAccao(online: readonly string[], proprio: string): number | null {
  const fila = [...new Set([...online, proprio])].sort()
  const posicao = fila.indexOf(proprio)
  if (posicao >= FILA_DA_ACCAO_MAX) return null
  return posicao * PASSO_DA_ACCAO_MS
}

/**
 * Whether a write in the child must be dropped because the author is not
 * entitled. Fail-closed: `por-saber` is not a drop, it is a HOLD (the caller
 * keeps it in the bounded pending queue and decides when the parent state
 * arrives). Only `nao` drops.
 */
export function escritaNoFilho(
  estado: EstadoDePermissoes,
  autor: string,
  acesso: AcessoDoFilho | undefined,
  membroDoPai: boolean,
): "aceitar" | "largar" | "reter" {
  const direito = direitoAoFilho(estado, autor, acesso, membroDoPai)
  return direito === "sim" ? "aceitar" : direito === "nao" ? "largar" : "reter"
}

/**
 * Whether an Add commit in the child is acceptable: every added account is
 * entitled and every added leaf declares the capability. An honest member that
 * sees a bad Add removes the leaf (the window is one commit, the same class as
 * "any member can commit" today).
 */
export function adicoesIndevidas(
  estado: EstadoDePermissoes,
  acesso: AcessoDoFilho | undefined,
  membrosDoPai: ReadonlySet<string>,
  adicionadas: readonly (FolhaDoFilho & { declara: boolean })[],
): FolhaDoFilho[] {
  if (estado.fundador === null) return []
  return adicionadas
    .filter((folha) => !folha.declara || direitoAoFilho(estado, folha.address, acesso, membrosDoPai.has(folha.address)) === "nao")
    .map(({ address, aparelho }) => ({ address, aparelho }))
}

// ------------------------------------------------------------- default, grouping

/**
 * Whether a new room is born private (decision D2, owner's final correction: Discord
 * parity).
 *
 * - Every community: a new room is OPEN, seen by every member. "Private" is a choice the
 *   creator makes (`escolha: "privada"`), and an open room can be made private later.
 * - The official Orwell community (the common room): the same, and a room assigned to
 *   roles is private.
 *
 * Visibility and encryption are separate questions: an open room is end-to-end encrypted
 * in the community's group, a private room in its own group.
 */
export function nascePrivada(opcoes: { comunidadeOficial: boolean; cargosDaSala: readonly string[]; escolha?: "privada" | "aberta" }): boolean {
  if (opcoes.escolha === "privada") return true
  if (opcoes.escolha === "aberta") return false
  return opcoes.comunidadeOficial && opcoes.cargosDaSala.some((role) => role !== CARGO_TODOS)
}

/**
 * The key that decides which child group a private room lives in. One group per
 * private category (decision D2): rooms of a private category share its access
 * list and its group. A private room outside a private category has its own.
 */
export function chaveDoFilho(sala: { room: string; category: string }, categoriaPrivada: boolean): string {
  return categoriaPrivada && sala.category !== "" ? `categoria:${sala.category}` : `sala:${sala.room}`
}

/**
 * The groups a device needs decoded right now: the parent communities it holds,
 * plus only the child groups of private rooms that are open on screen or have a
 * catch-up in progress. Phones load nothing else (D2 mitigation). The rest stay
 * sealed in the GroupStore until opened.
 */
export function gruposACarregar(entrada: {
  filhos: ReadonlySet<string>
  abertos: ReadonlySet<string>
  emRecuperacao: ReadonlySet<string>
}): Set<string> {
  const fora = new Set<string>()
  for (const filho of entrada.filhos) if (entrada.abertos.has(filho) || entrada.emRecuperacao.has(filho)) fora.add(filho)
  return fora
}

/**
 * The key-package pool size to keep on the server for this device.
 *
 * Every child seat spends one of this device's key packages. A member with
 * access to many private rooms is seated in them at once when a role is granted,
 * so the pool must cover the seats due now, with a floor (the usual pool) and a
 * ceiling (the server's cap per device). Seating is paced (one child at a time
 * per target) so the pool refills between seats.
 */
export function pacotesAlvo(base: number, lugaresPorVir: number, tecto: number): number {
  return Math.max(base, Math.min(tecto, base + Math.max(0, lugaresPorVir)))
}

// ------------------------------------------------------------- what others see

/**
 * The text of a `<#room>` pill for a room this device does not see. One answer
 * for a deleted room, a private room we are not in, and an id that never existed.
 * Saying "private room" would tell the reader a private room exists.
 */
export const PILULA_DESCONHECIDA = "unknown"

export function pilulaDaSala(room: string, nomes: ReadonlyMap<string, string>): string {
  return nomes.get(room) ?? PILULA_DESCONHECIDA
}

/** A room of a child, as the parent's sidebar draws it. */
export interface SalaProjectada {
  filho: string
  room: string
  name: string
  category: string
  position: number
  kind: "text" | "voice"
}

/**
 * The parent sidebar's private rooms: only the rooms of children this device
 * holds a group for and whose `filho.meta` names this parent and is not a
 * tombstone. A child we are not in contributes nothing, because nothing of it is
 * on this device.
 */
export function salasDosFilhos(
  pai: string,
  filhos: readonly { filho: string; meta: FilhoMeta | undefined; salas: readonly Omit<SalaProjectada, "filho">[] }[],
): SalaProjectada[] {
  const fora: SalaProjectada[] = []
  for (const { filho, meta, salas } of filhos) {
    if (!meta || meta.parent !== pai || meta.removed) continue
    for (const sala of salas) fora.push({ ...sala, filho, category: meta.category ?? sala.category })
  }
  return fora.sort((a, b) => a.position - b.position || a.room.localeCompare(b.room))
}

// ------------------------------------------------------------- mixed versions

/**
 * Whether a sibling device may receive a child's history (the history between
 * an account's devices). An old sibling would get payload kinds it does not know,
 * and, worse, the content of a room it has no seat in. Never.
 */
export function historiaDoFilhoParaIrmao(eFilho: boolean, irmaoDeclara: boolean): boolean {
  return !eFilho || irmaoDeclara
}

// ------------------------------------------------------------- D6: copy on convert

/** The byte budget for one `filho.copia`, well under the 512 KiB application frame. */
export const COPIA_BYTES_MAX = 192 * 1024

/**
 * Split the copied items into batches that each fit `COPIA_BYTES_MAX` and
 * `COPIA_ITENS_MAX`. Order is kept (oldest first). An item larger than the
 * budget alone travels alone (attachments are references, so this is rare).
 */
export function partirCopia(itens: readonly ItemRelatado[], tectoBytes = COPIA_BYTES_MAX, tectoItens = 128): ItemRelatado[][] {
  const codificador = new TextEncoder()
  const lotes: ItemRelatado[][] = []
  let lote: ItemRelatado[] = []
  let bytes = 0
  for (const item of itens) {
    const tamanho = codificador.encode(JSON.stringify(item)).length
    if (lote.length > 0 && (bytes + tamanho > tectoBytes || lote.length >= tectoItens)) {
      lotes.push(lote)
      lote = []
      bytes = 0
    }
    lote.push(item)
    bytes += tamanho
  }
  if (lote.length > 0) lotes.push(lote)
  return lotes
}

/** What the receiver does with one copied item. */
export type VeredictoDaCopia =
  | { ok: true; assinado: true }
  | { ok: true; assinado: false; porQuem: string }
  | { ok: false; razao: "sala" | "tipo" | "assinatura" | "copiador" }

/**
 * Judge one copied item. Pure: the signature and device-chain verdict come in
 * (`assinatura`: the result of `verificarAutoria(parent, item.a, item.p)` plus the
 * device check, or `"sem-autoria"`).
 *
 * - Only `message` (and its `edit`, `redact`, `reaction`) of the converted rooms.
 * - Signed and valid: the author's own words, shown as theirs.
 * - Signed and valid: any member may relay it (the signature is the proof).
 * - Unsigned (old client): kept only when the copier may define the access list
 *   (a manager), and shown as "copied by <copier>".
 * - A bad signature: dropped. A forged author is worse than a missing message.
 */
export function veredictoDaCopia(entrada: {
  item: ItemRelatado
  salas: ReadonlySet<string>
  assinatura: "valida" | "invalida" | "sem-autoria"
  copiador: string
  copiadorGere: boolean
}): VeredictoDaCopia {
  const tipo = entrada.item.p["t"]
  if (tipo !== "message" && tipo !== "edit" && tipo !== "redact" && tipo !== "reaction") return { ok: false, razao: "tipo" }
  const room = typeof entrada.item.p["room"] === "string" ? (entrada.item.p["room"] as string) : ""
  if (!entrada.salas.has(room)) return { ok: false, razao: "sala" }
  // A valid signature is its own proof: any member may relay it (a resend after a seat).
  if (entrada.assinatura === "valida") return { ok: true, assinado: true }
  if (entrada.assinatura === "invalida") return { ok: false, razao: "assinatura" }
  // Unsigned: only on the word of a manager.
  if (!entrada.copiadorGere) return { ok: false, razao: "copiador" }
  return { ok: true, assinado: false, porQuem: entrada.copiador }
}
