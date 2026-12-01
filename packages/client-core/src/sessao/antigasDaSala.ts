import { entradasDoCanal, type VaultContents } from "../vault.js"

/**
 * "Load older" in an EMPTY room (1.3.42): whether older messages of THIS room
 * may exist, not of the channel. A new room in a channel with history showed
 * the button with nothing to load; a quiet room whose messages are all older
 * than the channel's newest 100 must still show it.
 *
 * Proof, in this order:
 *  - this device's vault holds messages of the room (not drawn yet);
 *  - the archived conversation of the channel has pages (they do not say their
 *    rooms, so any page counts);
 *  - the members still have past of the channel for this account, AND the room
 *    existed before this account's seat: its stored declaration (`channelRooms`) is
 *    from before the seat, or it is the default room. A room renamed after the
 *    seat counts as new (accepted: the button then needs a line of the room). A room created after the seat
 *    has no past from before it.
 */
export function antigasNaSala(o: {
  contents: VaultContents
  canal: string
  /** The room (`""` is the default room). */
  sala: string
  /** The `seq` of this account's seat in the channel, or `null` (the founder, or unknown). */
  lugar: number | null
  /** The members still have past of this channel for this account (`hasOlderFromMembers`). */
  membrosTem: boolean
}): boolean {
  const daSala = (payload: Record<string, unknown>): boolean => ((payload["room"] as string | undefined) ?? "") === o.sala
  for (const entrada of entradasDoCanal(o.contents, o.canal)) {
    if (entrada.payload.t === "message" && daSala(entrada.payload as Record<string, unknown>)) return true
  }
  for (const entrada of o.contents.porArquivar?.[o.canal] ?? []) {
    if (entrada.payload.t === "message" && daSala(entrada.payload as Record<string, unknown>)) return true
  }
  if ((o.contents.arquivoDaConversa?.[o.canal]?.length ?? 0) > 0) return true
  if (!o.membrosTem || o.lugar === null) return false
  if (o.sala === "") return true
  // The room's stored declaration (`channelRooms`). Its `seq` after the seat: a room made (or renamed) since.
  const sala = o.contents.channelRooms?.[o.canal]?.[o.sala] as { seq?: number } | undefined
  if (!sala) return false
  return sala.seq === undefined || sala.seq < o.lugar
}
