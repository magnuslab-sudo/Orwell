/*
  The friendship and invite events stored in the vault, as the folds of the protocol read
  them (`foldFriendTies`, `foldInviteTies`).
*/
import { isInvitePayload, type FriendEvent, type InviteEvent } from "@enclave/protocol"
import { porOrdemDoServidor } from "../dobras.js"
import { canaisComEntradas, entradasDoCanal, type StoredChatMessage, type VaultContents } from "../vault.js"

/**
 * All friendship events this device has stored, in arrival order.
 *
 * Read from vault not memory: what decides if someone gets a seat in my feed must
 * survive closing the app, which is exactly when acceptance arrives and no one is
 * watching. Between channels there is no global order, and we do not need one, a
 * direct lives in the conversation of both, and that is one thing.
 *
 * **Within each channel, by SERVER ORDER** (`porOrdemDoServidor` in `dobras.ts`), not by the
 * order things entered the array. See the reason and the cost.
 */
export function friendEventsIn(contents: VaultContents, ledgerOf: (channel: string) => readonly StoredChatMessage[]): FriendEvent[] {
  const eventos: FriendEvent[] = []
  for (const channel of canaisComEntradas(contents)) {
    for (const entrada of ledgerOf(channel)) {
      // The vault stores payloads with no guaranteed shape (a newer version may have
      // written them). We narrow here to what the fold reads.
      const sentAt = entrada.payload["sentAt"]
      const note = entrada.payload["note"]
      // Withdrawal is a rejection with this field set: without it copied, the fold
      // would read "I rejected their request" where we said "I withdraw mine".
      const withdrawn = entrada.payload["withdrawn"]
      eventos.push({
        channel,
        sender: entrada.sender,
        payload: {
          t: entrada.payload.t,
          ...(typeof sentAt === "number" ? { sentAt } : {}),
          ...(typeof note === "string" ? { note } : {}),
          ...(withdrawn === true ? { withdrawn: true } : {}),
        },
      })
    }
  }
  return eventos
}

/**
 * All the invite messages this device has saved, in order of
 * arrival.
 *
 * Comes from the vault, not from memory, for the same reason as `#friendEvents`: what
 * decides if someone enters a channel has to survive closing the app,
 * which is precisely when an accept arrives and nobody is watching.
 *
 * **And in SERVER order within each channel** (`porOrdemDoServidor` in `dobras.ts`),
 * like friendships and with more reason: this fold decides who enters
 * a channel, and a response read before the invite it answers is discarded
 * forever by the `if (!tie) continue` in `foldInviteTies`.
 */
export function inviteEventsIn(contents: VaultContents): InviteEvent[] {
  const eventos: InviteEvent[] = []
  for (const channel of canaisComEntradas(contents)) {
    for (const entrada of porOrdemDoServidor(entradasDoCanal(contents, channel))) {
      // The vault stores payloads with no guaranteed shape (a newer version may have
      // written them). We narrow here to what the fold reads.
      const convite = entrada.payload["invite"]
      const resposta = entrada.payload["inviteReply"]
      const payload: InviteEvent["payload"] = {
        t: entrada.payload.t,
        ...(convite && typeof convite === "object" ? { invite: convite as InviteEvent["payload"]["invite"] } : {}),
        ...(resposta && typeof resposta === "object"
          ? { inviteReply: resposta as InviteEvent["payload"]["inviteReply"] }
          : {}),
      }
      if (!isInvitePayload(payload)) continue
      eventos.push({ channel, sender: entrada.sender, payload })
    }
  }
  return eventos
}
