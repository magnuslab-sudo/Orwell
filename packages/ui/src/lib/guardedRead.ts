import type { EnclaveBridge } from "../bridge.js"
import { recordDiagnostic } from "./diagnostics.js"
import { stackMinificada } from "./falhas.js"

/**
 * A synchronous read of the core that never throws into the screen (UX-6).
 *
 * The core reads the vault with hand-written narrowing, on purpose: a vault
 * written by a newer version must open here. One stored record of a shape it
 * did not expect (a room, a role, a ticket, a nickname, written by another
 * version or received in a catch-up) can make a read throw a native error.
 * On the web that error crossed the bridge into the draw of `Shell`, under the
 * outer boundary: Error 901, and again after every reload, because the record
 * stays in the vault. The desktop app already answered with the default value
 * and one complaint line (`ler` in `apps/client/src/renderer/bridge.ts`).
 *
 * Here: the default value, of the same shape the screen expects, and one line
 * `read-failed <name>` in the log that goes with "Report a bug". A read that
 * keeps failing writes its line once a minute, not once per draw: the log
 * holds 200 entries and a draw happens many times a second.
 */
const LOG_AGAIN_MS = 60_000
const lastLogged = new Map<string, number>()

function recordFailure(name: string, error: unknown): void {
  const now = Date.now()
  const before = lastLogged.get(name)
  if (before !== undefined && now - before < LOG_AGAIN_MS) return
  lastLogged.set(name, now)
  const errorName = error instanceof Error ? error.name : typeof error
  const frames = error instanceof Error ? stackMinificada(error.stack) : ""
  // Only the name and the frames: the engine's sentence can hold data.
  recordDiagnostic({
    kind: "error",
    code: "read-failed",
    detail: `read=${name} msg="${errorName}:"${frames ? ` stack=${frames}` : ""}`,
  })
}

/** The answer has the shape of the default: an array for an array, and so on. */
function sameShape(value: unknown, fallback: unknown): boolean {
  if (fallback === null) return true
  if (Array.isArray(fallback)) return Array.isArray(value)
  if (typeof fallback === "object") return value !== null && typeof value === "object" && !Array.isArray(value)
  return typeof value === typeof fallback
}

export function guardedRead<T>(name: string, read: () => T, fallback: T): T {
  try {
    const value = read()
    return sameShape(value, fallback) ? value : fallback
  } catch (error) {
    recordFailure(name, error)
    return fallback
  }
}

type Channels = EnclaveBridge["channels"]
type Permissions = NonNullable<Channels["permissoes"]>

/**
 * The default of every synchronous read, the same as the desktop `ler`. A
 * function, so no two answers share one array that a caller could change.
 */
const CHANNEL_READS: Partial<Record<keyof Channels, () => unknown>> = {
  meta: () => null,
  fichas: () => ({}),
  mayEdit: () => false,
  founder: () => null,
  admins: () => [],
  roles: () => [],
  adminRole: () => null,
  founderRole: () => null,
  roleStyles: () => ({}),
  rolesFor: () => [],
  mayManageRoles: () => false,
  rooms: () => [],
  closedRooms: () => [],
  removedRooms: () => [],
  categories: () => [],
  pins: () => [],
  mayPin: () => false,
  tickets: () => [],
  mayAttend: () => false,
  mayModerate: () => false,
  nicknames: () => ({}),
  mayDecideTicket: () => false,
  mayMove: () => false,
  mayInvite: () => false,
  mayExpel: () => false,
  mayDelete: () => false,
  mayMoveIn: () => false,
  mayMentionAll: () => false,
  // An old host without these answered "yes", and so does a failed read: the
  // core refuses on send anyway.
  mayTransmit: () => true,
  mayCreatePoll: () => true,
}

const PERMISSION_READS: Partial<Record<keyof Permissions, () => unknown>> = {
  todos: () => ({ powers: [], definido: false }),
  em: () => [],
  mayManageRole: () => false,
  delegacao: () => false,
  sobreposicoes: () => [],
  maySetSobreposicoes: () => false,
}

function guardAll<O extends object>(object: O, reads: Partial<Record<keyof O, () => unknown>>, prefix: string): O {
  const guarded: Record<string, unknown> = { ...(object as Record<string, unknown>) }
  for (const [key, fallback] of Object.entries(reads) as [string, () => unknown][]) {
    const read = (object as Record<string, unknown>)[key]
    if (typeof read !== "function") continue
    guarded[key] = (...args: unknown[]) => guardedRead(`${prefix}${key}`, () => read.apply(object, args), fallback())
  }
  return guarded as O
}

/** The channel reads of a bridge, each one guarded. Requests pass as they are. */
export function guardChannelReads(channels: Channels): Channels {
  const guarded = guardAll(channels, CHANNEL_READS, "")
  if (channels.permissoes) guarded.permissoes = guardAll(channels.permissoes, PERMISSION_READS, "permissoes.")
  return guarded
}
