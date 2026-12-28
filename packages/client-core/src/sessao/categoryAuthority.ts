/*
  Receiver authority over the room and category layout (1.4.8, permissions by category, phase 1).

  Before, a `channel.meta` or a `channel.category` was taken from any member of an
  MLS community: only `perms`, tombstones of rooms and pins were judged on receipt.
  Once a category decides who may do what in its rooms, moving a room out of a
  restricted category, changing who sees a category, or tombstoning it are acts of
  authority. A 1.4.8 receiver keeps the stored value when the author lacks
  `gerirsalas` where it acts, by the pattern of `sobreposicoesAGuardar`:

  - a room's `category` changes only if its author has `gerirsalas` in BOTH the old
    and the new category;
  - a category's `roles` and `removed` change only if its author has `gerirsalas`
    in that category;
  - a category tombstone from someone without it hides nothing (`categoryTombstoneCounts`,
    the idea of `#lapideValida` for rooms).

  Honest 1.4.5 to 1.4.7 senders already need `gerirsalas` to send these, so they pass.
  Without a known founder nobody has a power (`permissoesEm`), so nothing is granted.
  The public room's records come already judged by its server (`isServerAccepted`).
*/

type Payload = Record<string, unknown>

const categoryOf = (payload: unknown): string => {
  const value = (payload as { category?: unknown } | undefined)?.category
  return typeof value === "string" ? value : ""
}

/** The room's category before and after this record (`""` is no category). */
export function roomCategoryMove(stored: unknown, incoming: unknown): { from: string; to: string } | null {
  if (stored === undefined) return null
  const from = categoryOf(stored)
  const to = categoryOf(incoming)
  return from === to ? null : { from, to }
}

/** A room record about to be stored: an unauthorised move keeps the stored category. */
export function keepRoomCategory(next: Payload, stored: unknown, mayMove: boolean): void {
  if (mayMove || stored === undefined) return
  const from = categoryOf(stored)
  if (from === "") delete next["category"]
  else next["category"] = from
}

/** A category record about to be stored: without authority there, `roles` and `removed` stay as stored. */
export function keepCategoryAuthority(next: Payload, stored: unknown, mayManage: boolean): void {
  if (mayManage || stored === undefined) return
  const before = stored as { roles?: unknown; removed?: unknown }
  if (before.roles === undefined) delete next["roles"]
  else next["roles"] = structuredClone(before.roles)
  next["removed"] = before.removed === true
}

const ROOM_BODY = ["name", "topic", "category", "kind", "layout", "position", "closed", "removed"] as const
const BODY_DEFAULTS: Payload = { topic: "", category: "", kind: "text", layout: "", position: 0, closed: false, removed: false }

/**
 * Whether a declaration repeats the room as it is stored, pins aside (1.4.20). A
 * moderator with `fixar` alone republishes the whole room to pin a message: it is
 * then the same room with a newer stamp, taken as every version takes it. With any
 * other field changed, only its pins count.
 */
export function sameRoomBody(stored: unknown, incoming: unknown, categoryNow: string): boolean {
  const before: Payload = { ...(stored as Payload), category: categoryNow }
  const after = incoming as Payload
  const read = (body: Payload, field: string): unknown => body[field] ?? BODY_DEFAULTS[field]
  return ROOM_BODY.every((field) => read(before, field) === read(after, field)) && JSON.stringify(before["afk"]) === JSON.stringify(after["afk"])
}

/** A category tombstone counts only from someone who may manage rooms in that category. */
export function categoryTombstoneCounts(entry: { payload: unknown; por?: string | undefined } | undefined, mayManage: (author: string) => boolean): boolean {
  const raw = entry?.payload as { t?: unknown; removed?: unknown } | undefined
  return raw?.t === "channel.category" && raw.removed === true && entry?.por !== undefined && mayManage(entry.por)
}

/**
 * A room tombstone that counts: `removed: true`, written by someone who may
 * manage rooms in this channel (`gerirsalas`, the founder included), by the
 * role chain as this device knows it now. Read again on each use, so a
 * tombstone heard before the roles (a member joining by the card) counts once
 * the roles arrive.
 */
export function roomTombstoneCounts(entry: { payload: unknown; por?: string | undefined; prov?: true | undefined }, mayManage: (author: string) => boolean): boolean {
  const raw = entry.payload as { t?: unknown; removed?: unknown } | undefined
  return entry.prov !== true && raw?.t === "channel.meta" && raw.removed === true && entry.por !== undefined && mayManage(entry.por)
}
