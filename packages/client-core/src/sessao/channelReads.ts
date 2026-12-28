/*
  What the vault says of a channel: its roles, its rooms, its categories and its banner.

  Pure reads. The vault stores payloads raw, on purpose: a vault written by a newer
  version has to open here, so each function narrows by hand.
*/
import { CARGO_TODOS, compararCargos, POWERS, ROLE_COLOURS, SalaAfk, type Power, type RoleColour } from "@enclave/protocol"
import type { VaultContents } from "../vault.js"
import { competingStamp } from "./actStamps.js"
import { CARGO_FUNDADOR } from "./cargoDoFundador.js"
import type { SalaListada } from "./contrato.js"
import { ADMIN_ROLE } from "./tipos.js"

/** The category a room is shown under: a deleted one counts as none. */
type CategoryOf = (category: unknown, stamp: number) => string

// Named roles, assignable to people, each with the powers given to it, or
// none, which is the role that just marks who has channel access.
//
// The four powers aren't worth the same, and nothing at this layer can make them
// worth the same: `expulsar` tears the leaf from the MLS tree and moves the
// epoch, and that's cryptography; `convidar`, `renomear` and `mover` are
// convention that honest clients apply, and a changed client ignores them.
// Whoever shows this to the user must split the two, see `POWERS` and
// `CRYPTOGRAPHIC_POWERS` in the protocol, which exist so there aren't two
// hand-written lists disagreeing.
//
// Holding back a power is always convention, `expulsar` included: any member
// can commit a removal, and what stops them is each honest client refusing to
// offer it. The difference is in the effect, a completed expulsion can't be
// undone.

/**
 * The roles defined in this channel, in order. From the vault, like rooms.
 *
 * Without the built-in `admin` role: whoever shows roles to the user is who
 * names it, and a display name doesn't belong in the core. The powers of the
 * built-in are in `powersOf`, which decides.
 */
export function rolesIn(contents: VaultContents, channel: string): { role: string; name: string; powers: Power[]; colour?: RoleColour; position: number; rank: number }[] {
  const guardados = contents.channelRoles[channel] ?? {}
  const papeis: { role: string; name: string; powers: Power[]; colour?: RoleColour; position: number; rank: number }[] = []
  for (const [role, entrada] of Object.entries(guardados)) {
    // The vault stores payloads raw, on purpose: a vault written by a newer
    // version has to open here. Narrowing by hand is the price.
    const bruto = entrada.payload as {
      t: string
      name?: unknown
      powers?: unknown
      colour?: unknown
      position?: unknown
      rank?: unknown
      removed?: unknown
    }
    if (bruto.t !== "role.define" || typeof bruto.name !== "string" || bruto.removed === true) continue
    // The built-in's name lives here since it can change, but it's not a declared
    // role: it reads through `adminRole`. The `@todos` is also built-in, and
    // reads through `todosOf`.
    // The Founder role is a label only (1.4.11), read through `founderRole`.
    if (role === ADMIN_ROLE || role === CARGO_TODOS || role === CARGO_FUNDADOR) continue
    // A color this version doesn't know is a color this version can't paint, and
    // the right answer is don't paint, never drop the role. It's the same discount
    // of powers in the line below, with a difference that matters: there discarding
    // protects against granting what we don't understand, here we just lose
    // decoration. That's why the schema accepts the chain and it's judged here.
    const cor = ROLE_COLOURS.find((nome) => nome === bruto.colour)
    papeis.push({
      role,
      name: bruto.name,
      // A power this version doesn't know is a power this version can't evaluate,
      // and so won't grant. Discarding is the only safe answer: accepting it would
      // grant what we don't understand.
      powers: POWERS.filter((poder) => (Array.isArray(bruto.powers) ? (bruto.powers as unknown[]).includes(poder) : false)),
      // The key only exists when there's a color: `colour: undefined` in an object
      // is one thing, absence is another, and whoever reads next tells "didn't pick"
      // from "picked and didn't give".
      ...(cor ? { colour: cor } : {}),
      position: typeof bruto.position === "number" ? bruto.position : 0,
      // Absent is zero: the bottom of the hierarchy, where all roles from before 1.2 are.
      rank: typeof bruto.rank === "number" ? bruto.rank : 0,
    })
  }
  // The channel order: the hierarchy, top to bottom. The same everywhere (member
  // list, profile, role-giving menus), because everyone reads here. See
  // `compararCargos`.
  return papeis.sort(compararCargos)
}

/**
 * How the channel presents itself, with the timestamp that dated it.
 *
 * The timestamp travels together because whoever reads this almost always has
 * a SECOND source nearby: the messages still in memory. The rule between the
 * two is the timestamp. Without it, the vault would enter that comparison at
 * zero and lose against any `space.meta` that passes through the wire, no
 * matter how old it was. And `republishAuthority` does exactly that: republishes
 * the presentation with the ORIGINAL timestamp on purpose, so it does not win
 * over a deletion on the way. It would take just a second administrator who was
 * offline when the icon was set to republish it without it.
 *
 * What that cost was not a flickering icon. The properties sheet fills the
 * icon field with what is on screen, and a `space.meta` published from there
 * carries today's timestamp, which everyone's vault accepts because it is the
 * most recent. The icon died for everyone, and who killed it was whoever was
 * changing something else.
 */
export function bannerIn(contents: VaultContents, channel: string, clock: number): { name: string; topic?: string; icon?: string; iconRef?: string; iconMini?: string; updatedAt: number } | null {
  const guardado = contents.spaceMeta[channel]
  if (!guardado) return null
  // The vault stores payloads as `{ t: string } & Record<string, unknown>`, on
  // purpose: a vault written by a newer version must open here. Narrowing by
  // hand is the price, and it is better than a cast that would accept garbage.
  const bruto = guardado.payload as { t: string; name?: unknown; topic?: unknown; icon?: { inline?: unknown; ref?: unknown } }
  if (bruto.t !== "space.meta" || typeof bruto.name !== "string") return null
  // The icon in the store (Task 10): the interface asks for the bytes by `iconRef`, and the thumbnail by `iconMini`.
  const iconRef = typeof bruto.icon?.ref === "string" ? bruto.icon.ref : undefined
  const iconMini = iconRef ? contents.media?.[iconRef]?.mini : undefined
  return {
    name: bruto.name,
    ...(typeof bruto.topic === "string" ? { topic: bruto.topic } : {}),
    ...(typeof bruto.icon?.inline === "string" ? { icon: bruto.icon.inline } : {}),
    ...(iconRef ? { iconRef } : {}),
    ...(iconMini ? { iconMini } : {}),
    // The stamp it was written with, not the payload's: this is the one the guard
    // in `upsertSpaceMeta` uses to decide, and the two must agree.
    updatedAt: competingStamp(guardado, clock),
  }
}

/**
 * The closed rooms of a channel.
 *
 * Closing a room hides it, it does not delete it: what was said there stays in
 * the vault, and messages that continue to arrive with that identifier continue
 * to be stored. This exists so there is a way to bring it back. Without this,
 * closing was irreversible once the application restarted, and "hiding" came to
 * mean "losing".
 */
export function closedRoomsIn(contents: VaultContents, channel: string, categoryOf: CategoryOf): SalaListada[] {
  const guardadas = contents.channelRooms[channel] ?? {}
  const salas: SalaListada[] = []
  for (const [room, entrada] of Object.entries(guardadas)) {
    const bruto = entrada.payload as {
      t: string
      name?: unknown
      category?: unknown
      kind?: unknown
      layout?: unknown
      position?: unknown
      closed?: unknown
      removed?: unknown
    }
    if (bruto.t !== "channel.meta" || typeof bruto.name !== "string" || bruto.closed !== true) continue
    // A deleted room is not a closed room: it does not reopen, and is not offered
    // for reopening. The entry stays stored as a tombstone.
    if (bruto.removed === true) continue
    salas.push({
      room,
      name: bruto.name,
      category: categoryOf(bruto.category, entrada.at),
      kind: bruto.kind === "voice" ? "voice" : "text",
      ...(typeof bruto.layout === "string" && bruto.layout ? { layout: bruto.layout } : {}),
      position: typeof bruto.position === "number" ? bruto.position : 0,
      updatedAt: entrada.at,
    })
  }
  return salas.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
}

/**
 * The rooms of a channel, ordered by category and position.
 *
 * Read from the vault. A channel with no declared rooms has none: the interface
 * shows it as it always has, with just a chat, and that is what keeps channels
 * before this working.
 */
export function roomsIn(contents: VaultContents, channel: string, categoryOf: CategoryOf, afk: { room: string; minutos: number } | null): SalaListada[] {
  const guardadas = contents.channelRooms[channel] ?? {}
  const salas: SalaListada[] = []
  for (const [room, entrada] of Object.entries(guardadas)) {
    const bruto = entrada.payload as {
      t: string
      name?: unknown
      category?: unknown
      kind?: unknown
      layout?: unknown
      position?: unknown
      closed?: unknown
      removed?: unknown
    }
    if (bruto.t !== "channel.meta" || typeof bruto.name !== "string" || bruto.closed === true) continue
    if (bruto.removed === true) continue
    salas.push({
      room,
      name: bruto.name,
      category: categoryOf(bruto.category, entrada.at),
      kind: bruto.kind === "voice" ? "voice" : "text",
      ...(typeof bruto.layout === "string" && bruto.layout ? { layout: bruto.layout } : {}),
      position: typeof bruto.position === "number" ? bruto.position : 0,
      ...(afk && afk.room === room ? { afk: { minutos: afk.minutos } } : {}),
      updatedAt: entrada.at,
    })
  }
  return salas.sort(
    (a, b) => a.category.localeCompare(b.category) || a.position - b.position || a.name.localeCompare(b.name),
  )
}

/**
 * The declared categories in this channel, in order.
 *
 * Only the declared ones. Categories that exist because rooms name them
 * continue to come out of the room list, as they always have. This list is for
 * those that have no rooms yet, and to order them all.
 */
export function categoriesIn(contents: VaultContents, channel: string): { category: string; position: number; roles: string[]; updatedAt: number }[] {
  const guardadas = contents.channelCategories?.[channel] ?? {}
  const categorias: { category: string; position: number; roles: string[]; updatedAt: number }[] = []
  for (const [category, entrada] of Object.entries(guardadas)) {
    const bruto = entrada.payload as { t: string; position?: unknown; roles?: unknown; removed?: unknown }
    if (bruto.t !== "channel.category" || bruto.removed === true) continue
    categorias.push({
      category,
      position: typeof bruto.position === "number" ? bruto.position : 0,
      /**
       * The roles that see this category. Absent is an empty list, and empty
       * means EVERYONE. Never nobody.
       *
       * The distinction is decided here and is the cheapest to change. What is
       * stored in today's vaults does not have this field. Reading absence as
       * "nobody sees" would hide all categories that already exist from
       * everyone on the first startup after this version.
       */
      roles: Array.isArray(bruto.roles) ? bruto.roles.filter((papel): papel is string => typeof papel === "string") : [],
      // The vault's timestamp, for the reason in `SalaListada.updatedAt`.
      updatedAt: entrada.at,
    })
  }
  return categorias.sort((a, b) => a.position - b.position || a.category.localeCompare(b.category))
}

/**
 * The AFK room of this channel, if there is one (2/11/2026). See `SalaAfk` in
 * the protocol.
 *
 * Only one account. Two marked at the same time (two admins, two devices
 * without network) resolve here, and the same across all devices: the most
 * recent declaration wins, and on a tie the larger identifier wins. Only an
 * open voice room can be AFK; a closed or deleted one stops being AFK without
 * anyone having to unmark it.
 */
export function afkRoomIn(contents: VaultContents, channel: string): { room: string; minutos: number; at: number } | null {
  let vencedora: { room: string; minutos: number; at: number } | null = null
  for (const [room, entrada] of Object.entries(contents.channelRooms[channel] ?? {})) {
    const bruto = entrada.payload as { t?: unknown; kind?: unknown; closed?: unknown; removed?: unknown; afk?: unknown }
    if (bruto.t !== "channel.meta" || bruto.kind !== "voice" || bruto.closed === true || bruto.removed === true) continue
    const lido = SalaAfk.safeParse(bruto.afk)
    if (!lido.success) continue
    if (vencedora && (entrada.at < vencedora.at || (entrada.at === vencedora.at && room < vencedora.room))) continue
    vencedora = { room, minutos: lido.data.minutos, at: entrada.at }
  }
  return vencedora
}
