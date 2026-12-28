import { entradasDoCanal, HISTORY_MAX_PER_CHANNEL, tipoDoEstado, type StoredChatMessage, type StoredPayload, type VaultContents } from "../vault.js"
import { fixadasPresas } from "../fixadas.js"
import { porOrdem } from "./resumo.js"

/*
  Two differences between two digests that no report can close (Q-5). Each one was
  asked and answered again in every comparison, stored on the server each time.

   - A line past the conversation cap: here it waits in the archive, or is in it.
     Stored again, it goes to the top of the vault and straight back to the archive,
     as a copy.
   - A reaction taken back: the digest counts the act that adds and not the one that
     removes, so whoever missed the removal shows one item more. The others ask for
     it, and hold a newer act.
*/

/** Whether this conversation line is older than every line the cap leaves in the vault. */
export function pastTheCap(contents: VaultContents, channel: string, author: string, seq: number, payload: StoredPayload): boolean {
  if (payload.t !== "message" || seq < 0) return false
  // A recorded gap wants its line, wherever it ends up.
  if (contents.lacunas?.[channel]?.some((gap) => gap.seq === seq)) return false
  let newer = 0
  for (const entry of contents.history[channel] ?? []) if (tipoDoEstado(entry) === null && (entry.seq < 0 || entry.seq > seq)) newer += 1
  // A pinned message stays in the vault past the cap, so there it is a real lack.
  return newer >= HISTORY_MAX_PER_CHANNEL && !fixadasPresas(contents, channel).has(`${author}|${String(payload["id"])}`)
}

/** The last act of `author` with this emoji on this message, by the server's order. */
export function lastReactionAct(contents: VaultContents, channel: string, author: string, payload: StoredPayload): StoredChatMessage | undefined {
  let last: StoredChatMessage | undefined
  for (const entry of entradasDoCanal(contents, channel)) {
    const p = entry.payload
    if (p.t !== "reaction" || entry.sender !== author || p["target"] !== payload["target"] || p["emoji"] !== payload["emoji"]) continue
    if (last === undefined || porOrdem(last, entry) <= 0) last = entry
  }
  return last
}

/** Whether a reported removal takes back a reaction this device still shows. */
export function removalApplies(contents: VaultContents, channel: string, author: string, seq: number, payload: StoredPayload): boolean {
  const last = lastReactionAct(contents, channel, author, payload)
  return last !== undefined && last.payload["remove"] !== true && last.seq >= 0 && last.seq < seq
}
