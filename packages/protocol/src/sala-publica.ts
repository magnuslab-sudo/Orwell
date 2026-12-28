import { sha256 } from "@noble/hashes/sha2.js"
import { z } from "zod"
import { canonicalBytes, fromBase64, toBase64 } from "./canonical.js"
import { verificarEd25519 } from "./ed25519-nativo.js"
import { signWithDevice, verifyDeviceChain, type Identity } from "./identity.js"
import { base32Encode, MORADA_BYTES } from "./ids.js"
import { Payload, SalaAfk, Sobreposicao, type Power } from "./payload.js"
import { CorpoPublico, EventoPublico, EventoPublicoAssinado, TIPOS_DE_CORPO, VERSAO_DO_EVENTO_PUBLICO } from "./sala-publica-fio.js"

export { CorpoPublico, EventoPublico, EventoPublicoAssinado, TIPOS_DE_CORPO, VERSAO_DO_EVENTO_PUBLICO }
export { STAMP_AHEAD_MAX_MS } from "./stamps.js"
import { stampWithinBound } from "./stamps.js"
import {
  CARGO_ADMIN,
  CARGO_TODOS,
  PODERES_DE_TODOS_POR_OMISSAO,
  alturaDe,
  permissoesEm,
  podeAtribuir,
  podeGerirCargo,
  podeSobrepor,
  poderesConhecidos,
  roleRankWithinBounds,
  type CargoDefinido,
  type EstadoDePermissoes,
} from "./permissoes.js"

/**
 * The public common room (1.4.0, decision D1).
 *
 * **What it is.** The common room of a server stops being one MLS group of
 * every account. It becomes a room the SERVER keeps: events travel in clear,
 * each one signed by the device key of its author. The server checks the
 * signature, the device chain, the membership and the ban list, gives the event
 * a `seq` and stores it. Clients check the signature again and never take
 * authorship from the server.
 *
 * **Why.** The common room is open to every account on the server, and the
 * operator can make an account like anyone else. MLS gave it no secrecy that
 * holds against the operator; it only gave cost: one tree of every member,
 * every phone applying every commit, and a 12 MiB frame reached at about
 * 3,500 leaves (A-017). Here a join is one row, and a page is cut by bytes.
 *
 * **What the server can do.** Read the text and the state of this room, keep
 * them (encrypted at rest with a key of its own), withhold or reorder events.
 * **What it cannot do.** Forge an event, change one, or move one to another
 * author or another room: the signature covers the room, the author, the
 * device, the payload, the time and a per-device counter. See
 * `docs/THREAT-MODEL.md`, "The public common room".
 *
 * Direct conversations, communities, private rooms and calls are unchanged.
 *
 * **One rule, two sides.** Everything here is a pure function. The server
 * (`apps/server/src/sala-publica.ts`) and the client
 * (`packages/client-core/src/salaPublica.ts`) ask the same functions, as the
 * permissions model does (`permissoes.ts`).
 */

/**
 * The capability. The server announces it in `hello.ok` when its common room
 * is public; a client that can use it announces it in `hello`. Only a
 * connection that announced it sends and receives `pub.*` frames. An old client
 * never announces it and keeps the MLS common room (see the cutover runbook,
 * `docs/plans/2026-12-01-v140-sala-publica-cutover.md`).
 */
export const CAPACIDADE_SALA_PUBLICA = "sala-publica"
export const CAPACIDADE_FEED_DA_SALA_PUBLICA = "sala-publica-feed"

/** The client reads `pub.member`, the live join and leave of a member (1.4.1). Announced in `hello` only. */
export const CAPACIDADE_MEMBROS_DA_SALA_PUBLICA = "sala-publica-membros"

/**
 * The signature domain. It goes in front of every signed body, so a signature
 * made here never verifies as a login, a device certificate, an authorship
 * stamp or anything else this protocol signs, and the reverse.
 */
export const DOMINIO_DA_SALA_PUBLICA = "orwell:sala-publica:v1"

/**
 * The most bytes one signed body may take (canonical JSON). A message of 16,000
 * characters with a few small inline images fits. A large file does not: media
 * go by reference to the blob endpoint when it exists (plan section 3.8). The
 * operator can lower this (`ENCLAVE_SALA_PUBLICA_EVENTO_MAX_BYTES`), never raise it.
 */
export const EVENTO_PUBLICO_MAX_BYTES = 96 * 1024

/** The most bytes of events one page carries. Far below the 12 MiB frame cap. */
export const PAGINA_PUBLICA_MAX_BYTES = 512 * 1024

/** The most events one page carries, whatever their size. */
export const PAGINA_PUBLICA_MAX_EVENTOS = 200

/** The most addresses one `pub.members.result` carries. 1,000 addresses are about 80 KB. */
export const MEMBROS_PUBLICOS_POR_PAGINA = 1_000

/**
 * The payload types the public room carries. What is not here is refused by
 * the server (`pub-tipo`) and dropped by the client.
 *
 * Left out, each for a reason:
 * - `voice.*` except `voice.join` and `voice.leave`: the call (offers, keys,
 *   moves) is in the small MLS group of each voice room (`moradaDaVozPublica`).
 *   The two that say who is where travel here too, not stored.
 * - `post.*`: public feeds carry posts. Comments and reactions are separate actions.
 * - `member.left`: leaving is `pub.leave`, a frame, not an event.
 * - `space.removed`, `room.closed`: the common room belongs to the server.
 * - the friendship and invite book, `device.revoke`: they belong to directs and
 *   to the account channel.
 * - `buzz`: only in directs.
 */
export const TIPOS_DA_SALA_PUBLICA = [
  "message",
  "post",
  // The founding record the founder's cascade republishes. A plain event here: the founder is the server's claimant.
  "room.created",
  "edit",
  "redact",
  "reaction",
  "typing",
  // Who is in which voice room, never stored. The call itself is in the voice room's MLS group (`moradaDaVozPublica`).
  "voice.join",
  "voice.leave",
  // A move between voice rooms: an order from someone with `mover`, read by the moved person's client (stored, as in MLS).
  "voice.move",
  // No `profile`: profiles stay end-to-end encrypted (owner's encryption rule, 2026-12-01).
  "channel.meta",
  "channel.category",
  "space.meta",
  "role.define",
  "role.assign",
] as const
export type TipoDaSalaPublica = (typeof TIPOS_DA_SALA_PUBLICA)[number]
const DA_SALA_PUBLICA: ReadonlySet<string> = new Set(TIPOS_DA_SALA_PUBLICA)

/** Types that are delivered live and never stored. */
export const TIPOS_EFEMEROS_DA_SALA_PUBLICA: ReadonlySet<string> = new Set(["typing", "voice.join", "voice.leave"])

/** Just the body of a signed or stored event, in the canonical field set. */
export function corpoDe(evento: EventoPublicoAssinado): CorpoPublico {
  const corpo: CorpoPublico = { v: evento.v, canal: evento.canal, autor: evento.autor, ap: evento.ap, n: evento.n, em: evento.em, k: evento.k }
  if (evento.p !== undefined) corpo.p = evento.p
  if (evento.alvo !== undefined) corpo.alvo = evento.alvo
  if (evento.banido !== undefined) corpo.banido = evento.banido
  return corpo
}

/** The bytes the device signs: the domain, a zero byte, and the canonical body. */
export function mensagemDoEventoPublico(corpo: CorpoPublico): Uint8Array {
  const dominio = new TextEncoder().encode(DOMINIO_DA_SALA_PUBLICA)
  const corpoBytes = canonicalBytes(corpoDe(corpo as EventoPublicoAssinado))
  const saida = new Uint8Array(dominio.length + 1 + corpoBytes.length)
  saida.set(dominio, 0)
  saida.set(corpoBytes, dominio.length + 1)
  return saida
}

/** The size the cap reads: the canonical body, without the signatures. */
export function bytesDoCorpo(corpo: CorpoPublico): number {
  return canonicalBytes(corpoDe(corpo as EventoPublicoAssinado)).length
}

/**
 * Sign a body with this device. Throws when the body is not canonical (a float
 * in the payload) or is over `EVENTO_PUBLICO_MAX_BYTES`: the sender learns it
 * here, before the server refuses it.
 */
export function assinarEventoPublico(identidade: Identity, corpo: CorpoPublico): EventoPublicoAssinado {
  if (corpo.autor !== identidade.address) throw new Error("a public event is signed by its author")
  if (corpo.ap !== toBase64(identidade.deviceSigningPublicKey)) throw new Error("a public event is signed by this device")
  if (bytesDoCorpo(corpo) > EVENTO_PUBLICO_MAX_BYTES) throw new Error(ERRO_EVENTO_GRANDE, { cause: { max: EVENTO_PUBLICO_MAX_BYTES } })
  return {
    ...corpoDe(corpo as EventoPublicoAssinado),
    ck: toBase64(identidade.signingPublicKey),
    cert: toBase64(identidade.credential.signature),
    as: toBase64(signWithDevice(identidade, mensagemDoEventoPublico(corpo))),
  }
}

/** The message of the error a sender gets for a body over the cap. The interface maps it. */
export const ERRO_EVENTO_GRANDE = "public-event-too-large"

/** Why an event did not verify. Stable keys: the server logs them, the client counts them. */
export type RazaoDoEventoPublico = "esquema" | "versao" | "cadeia" | "assinatura" | "grande" | "tipo" | "forma" | "canal"

/** Parsing strips unknown fields. Check what it dropped before accepting the signed original. */
function soCamposReconhecidos(bruto: unknown, lido: unknown): boolean {
  if (bruto === null || typeof bruto !== "object") return true
  if (lido === null || typeof lido !== "object") return false
  const campos = lido as Record<string, unknown>
  return Object.entries(bruto).every(([chave, valor]) =>
    Object.hasOwn(campos, chave) && soCamposReconhecidos(valor, campos[chave]),
  )
}

/**
 * Check a signed event: shape, size, the device chain (the account signed this
 * device) and the device's signature over the body. **Returns, never throws**,
 * like `verifyDeviceChain`: a bad event is dropped, and the caller goes on.
 *
 * What this does not check, because it needs state: whether the device is still
 * in the account's manifest (the server checks it; a client checks it when it
 * knows the manifest), whether the author may do what the payload does
 * (`PermissoesDaSalaPublica`), and the counter (the server).
 */
export async function verificarEventoPublico(
  bruto: unknown,
  opcoes: { canal?: string; maxBytes?: number; rejeitarCamposDesconhecidosDoPost?: boolean } = {},
): Promise<{ ok: true; evento: EventoPublicoAssinado } | { ok: false; razao: RazaoDoEventoPublico }> {
  const lido = EventoPublicoAssinado.safeParse(bruto)
  if (!lido.success) return { ok: false, razao: "esquema" }
  const evento = lido.data
  if (opcoes.canal !== undefined && evento.canal !== opcoes.canal) return { ok: false, razao: "canal" }
  if (evento.k === "payload") {
    if (evento.p === undefined || evento.alvo !== undefined || evento.banido !== undefined) return { ok: false, razao: "forma" }
    if (!DA_SALA_PUBLICA.has(String(evento.p.t))) return { ok: false, razao: "tipo" }
  } else if (evento.p !== undefined || evento.alvo === undefined || evento.banido === undefined) {
    return { ok: false, razao: "forma" }
  }
  let bytes: number
  try {
    bytes = bytesDoCorpo(evento)
  } catch {
    return { ok: false, razao: "esquema" }
  }
  if (bytes > Math.min(opcoes.maxBytes ?? EVENTO_PUBLICO_MAX_BYTES, EVENTO_PUBLICO_MAX_BYTES)) return { ok: false, razao: "grande" }
  const contaChave = fromBase64(evento.ck)
  const aparelho = fromBase64(evento.ap)
  if (!verifyDeviceChain({ address: evento.autor, accountKey: contaChave, deviceKey: aparelho, signature: fromBase64(evento.cert) })) {
    return { ok: false, razao: "cadeia" }
  }
  const boa = await verificarEd25519(fromBase64(evento.as), mensagemDoEventoPublico(evento), aparelho)
  if (!boa) return { ok: false, razao: "assinatura" }
  if (evento.p?.t === "post") {
    const post = Payload.safeParse(evento.p)
    if (!post.success || post.data.t !== "post" || !post.data.room || evento.p.poll !== undefined) {
      return { ok: false, razao: "forma" }
    }
    if (opcoes.rejeitarCamposDesconhecidosDoPost && !soCamposReconhecidos(evento.p, post.data)) {
      return { ok: false, razao: "forma" }
    }
  }
  return { ok: true, evento }
}

// ------------------------------------------------------------- voice rooms

/**
 * The address of the small MLS group behind a voice room of the public room
 * (plan 3.2).
 *
 * The text of the public room is in clear to the server; its calls are not.
 * Each voice room has its own MLS group, made by the first person who joins the
 * call and joined by card by the next ones. The media key of the call (SFrame)
 * comes from that group's exporter, as in any other channel, so the server
 * routes media it cannot read.
 *
 * Derived, so every client and the server name the same group without asking:
 * `H("orwell-public-voice-v1" || room || 0 || roomId)`, in the opaque address
 * form. The server computes it for each voice room of the room's state, and
 * gives a card only for these addresses, and only to a member who is not banned.
 */
export function moradaDaVozPublica(canal: string, room: string): string {
  const servidor = canal.slice(canal.indexOf(":") + 1)
  const entrada = new TextEncoder().encode(`orwell-public-voice-v1\u0000${canal}\u0000${room}`)
  return `!${base32Encode(sha256(entrada).subarray(0, MORADA_BYTES))}:${servidor}`
}

// ------------------------------------------------------------------ state

/**
 * The state key of an event, or `null` when the event is not state.
 *
 * State is what the room IS, not what was said in it: rooms, categories, the
 * room's name, roles, who holds which role, each member's profile, and the
 * bans. The server keeps the latest accepted event per key, out of retention,
 * and a client reads it by delta (`pub.state`). The rest of the log ages out
 * after the retention days, as today.
 */
export function chaveDeEstado(corpo: Pick<CorpoPublico, "k" | "p" | "alvo" | "autor">): string | null {
  if (corpo.k === "ban") return corpo.alvo !== undefined ? `ban:${corpo.alvo}` : null
  const p = corpo.p
  if (!p) return null
  switch (p.t) {
    case "channel.meta":
      return typeof p.room === "string" ? `sala:${p.room}` : null
    case "channel.category":
      return typeof p.category === "string" ? `categoria:${p.category}` : null
    case "space.meta":
      return "espaco"
    case "role.define":
      return typeof p.role === "string" ? `cargo:${p.role}` : null
    case "role.assign":
      return typeof p.subject === "string" ? `atribuicao:${p.subject}` : null
    default:
      return null
  }
}

/**
 * The fields of a room or a category that say nothing when they are absent (1.4.20, B-1):
 * "does not change", never "remove". A pin, a rename or a slow-mode change repeats the room
 * without the others. An empty list, a zero and an empty text are how each one is removed.
 *
 * The body is signed, so the server cannot merge them into one row: next to the newest event
 * of a key it keeps the last one that spoke of each of these. See `#keepUnsaidFields` in the
 * server.
 */
export function fieldsAbsentUnchanged(p: Record<string, unknown> | undefined): readonly string[] {
  if (p?.["t"] === "channel.meta") return ["perms", "slow", "pinned", "topic"]
  return p?.["t"] === "channel.category" ? ["perms"] : []
}

/** The state key of the last event that spoke of `field`, when the newest event of `key` did not. */
export function keyOfUnsaidField(field: string, key: string): string {
  return `campo:${field}:${key}`
}

/**
 * Whether the payload of a state event is one every client can read (1.4.20, B-2).
 *
 * The client refuses a whole event that fails the schema: a room stored with `pinned: 5` was
 * never seen by whoever joined after. `pinnedProof`, `slow` and `perms` fall back to absent when
 * malformed, so that a client keeps the room; the server refuses them instead of storing them.
 */
export function readableStatePayload(corpo: Pick<CorpoPublico, "k" | "p">): boolean {
  if (corpo.k !== "payload") return true
  const lido = Payload.safeParse(corpo.p)
  if (!lido.success) return false
  const dado = lido.data as Record<string, unknown>
  return ["pinnedProof", "slow", "perms"].every((campo) => corpo.p?.[campo] === undefined || dado[campo] !== undefined)
}

/** The stamp a state event carries, the field the "newest wins" rule reads. */
export function carimboDoEstado(corpo: Pick<CorpoPublico, "k" | "p" | "em">): number {
  if (corpo.k === "ban") return corpo.em
  const p = corpo.p ?? {}
  const campo = p.t === "role.define" ? p.definedAt : p.t === "role.assign" ? p.assignedAt : p.updatedAt
  return typeof campo === "number" && Number.isSafeInteger(campo) ? campo : corpo.em
}

/**
 * Whether a state event's stamp is within `STAMP_AHEAD_MAX_MS` of its own
 * `em` (1.4.7, U4). The server keeps `em` near its clock (`pub-relogio`), so a
 * stamp past this bound is a far-future stamp that would hold its key for
 * ever. The server refuses it at receipt (`pub-relogio`), the fold refuses it
 * (also a row stored before the bound), and a client does not apply it. A
 * non-state event and a ban (its stamp IS `em`) always pass.
 */
export function stateStampWithinBound(corpo: Pick<CorpoPublico, "k" | "p" | "em" | "alvo" | "autor">): boolean {
  if (corpo.k === "ban" || chaveDeEstado(corpo) === null) return true
  return stampWithinBound(carimboDoEstado(corpo), corpo.em)
}

// ------------------------------------------------------------ permissions

interface CargoNoEstado extends CargoDefinido {
  definedAt: number
}

/**
 * Whether `actor` may ban (or lift the ban of) `alvo`, in any channel: `banir`,
 * the target below the actor (never the founder, never oneself, an admin does
 * not ban another admin), and a known founder (fail closed, 1.3.38). The public
 * room's server, its clients and the MLS communities (A-015) ask this one rule.
 */
export function podeBanirEm(estado: EstadoDePermissoes, actor: string, alvo: string): boolean {
  if (estado.fundador === null || alvo === estado.fundador || alvo === actor) return false
  if (!permissoesEm(estado, actor).includes("banir")) return false
  return alturaDe(estado, alvo) < alturaDe(estado, actor)
}

/**
 * Whether `actor` may expel `alvo` (H-2, 1.4.20): the shape of `podeBanirEm`, with
 * `expulsar`. Until then a low role with `expulsar` took administrators out.
 */
export function podeExpulsarEm(estado: EstadoDePermissoes, actor: string, alvo: string): boolean {
  if (estado.fundador === null || alvo === estado.fundador || alvo === actor) return false
  if (!permissoesEm(estado, actor).includes("expulsar")) return false
  return alturaDe(estado, alvo) < alturaDe(estado, actor)
}

/**
 * What a room IS, apart from its pins: the fields only `gerirsalas` may state
 * (1.4.17.1). The category and the overrides are held next to these.
 *
 * Until 1.4.17 the fold held the category, the overrides and what a feed room
 * needs, and nothing else. A `channel.meta` replaces the whole room, so an
 * author with `fixar` alone could send one with another name, kind, layout or
 * place, or with the room closed or deleted, and it was taken as a pin update.
 * A pin update repeats the room as it is and adds the list, so each of these
 * fields is now compared with the room held.
 *
 * Read from the event as it was signed, with the reading every client gives an
 * absent field (the defaults of `channel.meta` in `payload.ts`), so an event
 * stored by any version folds to the same room.
 */
interface FormaDaSala {
  name: string
  kind: "text" | "voice"
  layout: string
  position: number
  closed: boolean
  removed: boolean
  /** The minutes of the AFK mark of a voice room, or `undefined`. */
  afk: number | undefined
  /** Absent in the event: what was held. See `fieldsAbsentUnchanged`. */
  topic: string
  slow: number
}

interface SalaNoEstado extends FormaDaSala {
  category: string
  perms: Sobreposicao[] | undefined
  updatedAt: number
  feed: boolean
  aberta: boolean
}

function formaDaSala(p: Record<string, unknown>, antes: FormaDaSala | undefined): FormaDaSala {
  const kind = p["kind"] === "voice" ? "voice" : "text"
  return {
    name: typeof p["name"] === "string" ? p["name"] : "",
    kind,
    layout: typeof p["layout"] === "string" ? p["layout"] : "",
    position: typeof p["position"] === "number" ? p["position"] : 0,
    closed: p["closed"] === true,
    removed: p["removed"] === true,
    afk: kind === "voice" ? SalaAfk.safeParse(p["afk"]).data?.minutos : undefined,
    topic: typeof p["topic"] === "string" ? p["topic"] : (antes?.topic ?? ""),
    slow: typeof p["slow"] === "number" ? p["slow"] : (antes?.slow ?? 0),
  }
}

function mesmaForma(a: FormaDaSala, b: FormaDaSala): boolean {
  return (
    a.name === b.name &&
    a.kind === b.kind &&
    a.layout === b.layout &&
    a.position === b.position &&
    a.closed === b.closed &&
    a.removed === b.removed &&
    a.afk === b.afk &&
    a.topic === b.topic &&
    a.slow === b.slow
  )
}

/**
 * The permissions state of the public room, folded from its signed state
 * events. The same answers as the MLS path (`permissoesEm` and the rules next
 * to it), with the founder the server knows: the owner of the room's claim.
 *
 * **Fail closed (1.3.38).** No known founder: nobody holds a management power,
 * nobody bans, and no role or room change is accepted.
 *
 * A change is accepted when its author may make it on the state BEFORE it, and
 * when its stamp is newer than the one held for the same key and not past its
 * own `em` by more than `STAMP_AHEAD_MAX_MS` (1.4.7, U4). Events are folded
 * in `seq` order, the server's order, on both sides.
 */
export class PermissoesDaSalaPublica {
  readonly fundador: string | null
  readonly #cargos = new Map<string, CargoNoEstado>()
  #todos: { powers: Power[]; definedAt: number } | null = null
  readonly #atribuicoes = new Map<string, { roles: string[]; assignedAt: number }>()
  readonly #salas = new Map<string, SalaNoEstado>()
  readonly #categorias = new Map<string, { perms: Sobreposicao[] | undefined; updatedAt: number }>()
  #espaco = 0

  constructor(fundador: string | null) {
    this.fundador = fundador
  }

  /** The `EstadoDePermissoes` the pure rules read. */
  readonly estado: EstadoDePermissoes = {
    fundador: null,
    cargosDe: (address) => this.#atribuicoes.get(address)?.roles ?? [],
    cargo: (role) => {
      if (role === CARGO_ADMIN || role === CARGO_TODOS) return undefined
      const cargo = this.#cargos.get(role)
      return cargo ? { powers: cargo.powers, rank: cargo.rank } : undefined
    },
    todos: PODERES_DE_TODOS_POR_OMISSAO,
    categoriaDaSala: (room) => this.#salas.get(room)?.category ?? "",
    sobreposicoesDaSala: (room) => this.#salas.get(room)?.perms,
    sobreposicoesDaCategoria: (category) => this.#categorias.get(category)?.perms,
  }

  /** What `address` may do here, in a room or in the whole room. */
  poderes(address: string, sala?: string): Power[] {
    return permissoesEm(this.#ler(), address, sala !== undefined ? { sala } : {})
  }

  podePublicar(address: string, room: string): boolean {
    const sala = this.#salas.get(room)
    return this.fundador !== null && sala?.feed === true && sala.aberta && this.poderes(address, room).includes("escrever")
  }

  #ler(): EstadoDePermissoes {
    return Object.assign(this.estado, { fundador: this.fundador, todos: this.#todos?.powers ?? PODERES_DE_TODOS_POR_OMISSAO })
  }

  /**
   * Whether `actor` may ban (or lift the ban of) `alvo`. Needs `banir`, and the
   * target must be below the actor: never the founder, never oneself, and an
   * admin does not ban another admin. Fail closed without a founder.
   */
  podeBanir(actor: string, alvo: string): boolean {
    return podeBanirEm(this.#ler(), actor, alvo)
  }

  /**
   * Whether this state event may be taken: the author may make it, and it is
   * newer than what is held for its key. Does not change anything. A non-state
   * event is always `true` (its rules are the client's, as in MLS).
   */
  aceita(corpo: CorpoPublico): boolean {
    return this.#decidir(corpo, false)
  }

  /** `aceita`, and when it is accepted, folds it in. Returns the verdict. */
  aplicar(corpo: CorpoPublico): boolean {
    return this.#decidir(corpo, true)
  }

  /**
   * Folds a row the server already accepted (1.4.7, U10): the stamp order and
   * the stamp bound hold, the author's present powers are not asked again. Only
   * for the server's own stored state (`foldAcceptedState`). Fail closed
   * without a founder, as `aplicar`.
   */
  aplicarAceite(corpo: CorpoPublico): boolean {
    return this.#decidir(corpo, true, false)
  }

  #decidir(corpo: CorpoPublico, mudar: boolean, julgar = true): boolean {
    const estado = this.#ler()
    // Not judged: each power check below passes. Never without a founder (fail closed).
    if (!julgar && estado.fundador === null) return false
    const autor = corpo.autor
    if (corpo.k === "ban") return corpo.alvo !== undefined && this.podeBanir(autor, corpo.alvo)
    const p = corpo.p ?? {}
    const carimbo = carimboDoEstado(corpo)
    // A far-future stamp never takes a key, nor keeps one (1.4.7, U4).
    if (!stateStampWithinBound(corpo)) return false
    switch (p.t) {
      case "role.define": {
        const role = typeof p.role === "string" ? p.role : ""
        if (role === "" || role === CARGO_ADMIN) return role === CARGO_ADMIN && (estado.fundador === autor || estado.cargosDe(autor).includes(CARGO_ADMIN))
        const poderes = poderesConhecidos(Array.isArray(p.powers) ? p.powers : [])
        if (role === CARGO_TODOS) {
          if ((this.#todos?.definedAt ?? -1) >= carimbo) return false
          if (julgar && !podeGerirCargo(estado, autor, CARGO_TODOS, { depois: { powers: poderes, rank: -1 } })) return false
          if (mudar) this.#todos = { powers: p.removed === true ? [...PODERES_DE_TODOS_POR_OMISSAO] : poderes, definedAt: carimbo }
          return true
        }
        // A rank outside the locked places is refused, not read as the old one (1.4.7).
        if (p.removed !== true && !roleRankWithinBounds(p.rank)) return false
        const antes = this.#cargos.get(role)
        if (antes && antes.definedAt >= carimbo) return false
        const rank = typeof p.rank === "number" && Number.isSafeInteger(p.rank) ? p.rank : (antes?.rank ?? 0)
        const depois = p.removed === true ? undefined : { powers: poderes, rank }
        if (julgar && !podeGerirCargo(estado, autor, role, { antes, depois })) return false
        if (mudar) {
          if (depois) this.#cargos.set(role, { ...depois, definedAt: carimbo })
          else this.#cargos.delete(role)
        }
        return true
      }
      case "role.assign": {
        const subject = typeof p.subject === "string" ? p.subject : ""
        const roles = Array.isArray(p.roles) ? p.roles.filter((role): role is string => typeof role === "string") : []
        // A ban or a timeout is not an assignment (P-6, 1.4.20): the room has its own ban event, and a client
        // that read either of them here let go of the roles the event replaced on the server.
        if (julgar && (p.ban !== undefined || p.mute !== undefined)) return false
        const antes = this.#atribuicoes.get(subject)
        if (subject === "" || (antes && antes.assignedAt >= carimbo)) return false
        if (julgar && !podeAtribuir(estado, autor, subject, antes?.roles ?? [], roles)) return false
        if (mudar) this.#atribuicoes.set(subject, { roles, assignedAt: carimbo })
        return true
      }
      case "channel.meta": {
        const room = typeof p.room === "string" ? p.room : ""
        const antes = this.#salas.get(room)
        if (antes && antes.updatedAt >= carimbo) return false
        // Absent says nothing (B-1): read as "none", a pin opened a read-only room to everybody.
        const perms = lerSobreposicoes(p.perms) ?? antes?.perms
        const category = typeof p.category === "string" ? p.category : ""
        const poderes = this.poderes(autor, room)
        // Pins are written through `channel.meta` by whoever has `fixar` there;
        // the rest of a room (name, kind, place, overrides) needs `gerirsalas`.
        const geremSalas = !julgar || poderes.includes("gerirsalas")
        if (!geremSalas && !poderes.includes("fixar")) return false
        if (!geremSalas && antes && (antes.category !== category || mudouSobreposicoes(antes.perms, perms))) return false
        if (!geremSalas && !antes) return false
        if (julgar && mudouSobreposicoes(antes?.perms, perms) && !podeSobrepor(estado, autor, { sala: room }, antes?.perms, perms ?? [])) return false
        const feed = p.layout === "feed" && (p.kind === "text" || p.kind === undefined)
        const aberta = p.removed !== true && p.closed !== true
        if (!geremSalas && (antes?.feed !== feed || (feed && antes.aberta !== aberta))) return false
        // With `fixar` alone the room goes back exactly as it is held (1.4.17.1): only the pins may differ.
        const forma = formaDaSala(p, antes)
        if (!geremSalas && !(antes && mesmaForma(antes, forma))) return false
        if (mudar) this.#salas.set(room, { category, perms, updatedAt: carimbo, feed, aberta, ...forma })
        return true
      }
      case "channel.category": {
        const category = typeof p.category === "string" ? p.category : ""
        const antes = this.#categorias.get(category)
        if (antes && antes.updatedAt >= carimbo) return false
        const perms = lerSobreposicoes(p.perms) ?? antes?.perms
        if (julgar && !permissoesEm(estado, autor, { categoria: category }).includes("gerirsalas")) return false
        if (julgar && mudouSobreposicoes(antes?.perms, perms) && !podeSobrepor(estado, autor, { categoria: category }, antes?.perms, perms ?? [])) return false
        if (mudar) this.#categorias.set(category, { perms, updatedAt: carimbo })
        return true
      }
      case "space.meta": {
        if (this.#espaco >= carimbo) return false
        if (julgar && !this.poderes(autor).includes("renomear")) return false
        if (mudar) this.#espaco = carimbo
        return true
      }
      default:
        return true
    }
  }
}

/** A state event about roles: a definition or an assignment. Folded first (`dobrarEstadoGuardado`). */
export function eDeCargos(corpo: Pick<CorpoPublico, "k" | "p">): boolean {
  return corpo.k === "payload" && (corpo.p?.t === "role.define" || corpo.p?.t === "role.assign")
}

/**
 * Fold the STORED state of the room (the latest accepted event per key, in
 * `seq` order) into `permissoes` (1.4.5, D2 of the audit). Returns the events
 * that were not taken.
 *
 * The stored state is not the log: it keeps only the newest event per key, so
 * the event that gave an author a power can sit at a higher `seq` than the
 * change that power allowed (a role re-assigned later). Folded once in `seq`
 * order, that change was refused, and a restart or a fresh device lost roles
 * and rooms the server had taken. Every stored event was accepted when it was
 * sent, so the fold takes what it can in passes until nothing more comes in:
 * first roles and assignments (the powers), then the rest (rooms, categories,
 * the banner), which are judged against those powers. Never a change the rules
 * refuse: each event still passes `aplicar`.
 */
export function dobrarEstadoGuardado(permissoes: PermissoesDaSalaPublica, eventos: readonly CorpoPublico[]): CorpoPublico[] {
  const ate = (lista: readonly CorpoPublico[]): CorpoPublico[] => {
    let falta = [...lista]
    for (;;) {
      const antes = falta.length
      falta = falta.filter((corpo) => !permissoes.aplicar(corpo))
      if (falta.length === 0 || falta.length === antes) return falta
    }
  }
  return [...ate(eventos.filter(eDeCargos)), ...ate(eventos.filter((corpo) => !eDeCargos(corpo)))]
}

/**
 * Fold the server's OWN stored state (1.4.7, U10): every row was accepted when
 * it was sent, so each is taken in `seq` order without asking again whether its
 * author holds the power today. `dobrarEstadoGuardado` re-judged each row against
 * the present powers, and so dropped the roles, assignments, rooms and names a
 * moderator made before being demoted, on every restart. Newest stamp per key
 * and the stamp bound (U4) still hold. Returns the rows not taken.
 *
 * Only for rows the server itself stored. Judging a NEW event stays `aceita`.
 */
export function foldAcceptedState(permissoes: PermissoesDaSalaPublica, eventos: readonly CorpoPublico[]): CorpoPublico[] {
  return eventos.filter((corpo) => !permissoes.aplicarAceite(corpo))
}

function lerSobreposicoes(valor: unknown): Sobreposicao[] | undefined {
  if (valor === undefined) return undefined
  const lido = z.array(Sobreposicao).max(16).safeParse(valor)
  return lido.success ? lido.data : undefined
}

function mudouSobreposicoes(antes: readonly Sobreposicao[] | undefined, depois: readonly Sobreposicao[] | undefined): boolean {
  return JSON.stringify(antes ?? []) !== JSON.stringify(depois ?? [])
}
