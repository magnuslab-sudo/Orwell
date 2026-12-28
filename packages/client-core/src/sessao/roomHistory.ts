import type { ItemRelatado } from "@enclave/protocol"
import { apagadoNoArquivo, edicaoNoArquivo, entradasDoCanal, type EmendasArquivadas, type StoredChatMessage, type VaultContents } from "../vault.js"

/**
 * Everything this device holds of a channel's conversation, as stored: the
 * archive pages, what waits for a page, the vault, and what waits for the vault.
 *
 * `history()` is the screen's view: the vault only (the newest lines), with each
 * payload prepared for whoever reads it. A copy made from it lost the archived
 * messages, and broke the signature of the ones that mention a role of the
 * reader (I-2).
 */
export interface RoomHistorySource {
  contents(): VaultContents
  /** Entries waiting for the next vault write. */
  pending(channel: string): StoredChatMessage[]
  /** One archive page. Throws "conversation archive page is missing" when it does not open. */
  readPage(channel: string, index: number): Promise<StoredChatMessage[]>
}

/** Oldest first. `newestLines`: stop at the archive page that completes this many conversation lines. */
export async function wholeHistory(source: RoomHistorySource, channel: string, newestLines = Infinity): Promise<StoredChatMessage[]> {
  const read = new Map<string, StoredChatMessage[]>()
  for (;;) {
    const contents = source.contents()
    const index = contents.arquivoDaConversa?.[channel] ?? []
    // One synchronous snapshot at the end, so a page sealed while we read is neither lost nor counted twice.
    const recent = [...(contents.porArquivar?.[channel] ?? []), ...entradasDoCanal(contents, channel), ...source.pending(channel)]
    let lines = recent.reduce((n, entry) => (entry.payload.t === "message" ? n + 1 : n), 0)
    let wanted = index.length
    while (wanted > 0 && lines < newestLines) lines += index[--wanted]!.n
    const missing = index.findIndex((page, i) => i >= wanted && !read.has(page.sha))
    if (missing < 0) return [...index.slice(wanted).flatMap((page) => read.get(page.sha)!), ...recent]
    const { sha } = index[missing]!
    read.set(sha, await source.readPage(channel, missing))
  }
}

const idOf = (entry: StoredChatMessage): string | null => (typeof entry.payload["id"] === "string" ? (entry.payload["id"] as string) : null)
const targetOf = (entry: StoredChatMessage): string => String(entry.payload["target"] ?? "")

/** One entry, told apart from the others in a copy that goes in more than one pass. */
export function copyKey(item: ItemRelatado): string {
  const p = item.p
  return typeof p["id"] === "string" ? `${item.a}|${p["id"]}` : `${item.a}|${String(p["t"])}|${String(p["target"])}|${String(p["emoji"])}|${String(p["remove"] === true)}`
}

/**
 * The conversation of some rooms, ready to copy into another group: the raw
 * payloads, so the signatures hold.
 *
 * Edits and reactions name a message and no room, so they follow their message.
 * A deleted message does not travel, nor does its deletion: the copy never
 * brings back what its author, or a moderator, took away.
 */
export function conversationOfRooms(
  entries: readonly StoredChatMessage[],
  rooms: ReadonlySet<string>,
  options: {
    amendments: EmendasArquivadas | undefined
    mayModerate(who: string): boolean
    /** The screen shows this entry (a line written in a read-only room by someone who may not is hidden). */
    visible(entry: StoredChatMessage): boolean
  },
): ItemRelatado[] {
  const deletedBy = new Map<string, Set<string>>()
  for (const entry of entries) {
    if (entry.payload.t !== "redact") continue
    const target = targetOf(entry)
    deletedBy.set(target, (deletedBy.get(target) ?? new Set()).add(entry.sender))
  }
  const deleted = (entry: StoredChatMessage, id: string): boolean =>
    [...(deletedBy.get(id) ?? [])].some((who) => who === entry.sender || options.mayModerate(who)) ||
    apagadoNoArquivo(options.amendments, entry, options.mayModerate)

  const authors = new Map<string, string>()
  const items = new Map<string, ItemRelatado>()
  const add = (entry: StoredChatMessage): void => {
    const item: ItemRelatado = { s: entry.seq, a: entry.sender, p: entry.payload as unknown as Record<string, unknown> }
    const key = copyKey(item)
    if (!items.has(key)) items.set(key, item)
  }
  for (const entry of entries) {
    if (entry.payload.t !== "message" || entry.herdado === true || !rooms.has(String(entry.payload["room"] ?? ""))) continue
    const id = idOf(entry)
    if (id === null || deleted(entry, id) || !options.visible(entry)) continue
    if (!authors.has(id)) authors.set(id, entry.sender)
    add(entry)
  }
  // The last word of each person on each emoji: a reaction taken back does not travel.
  const reactions = new Map<string, StoredChatMessage>()
  for (const entry of entries) {
    const target = targetOf(entry)
    const author = authors.get(target)
    if (author === undefined || entry.herdado === true) continue
    if (entry.payload.t === "edit" && (entry.sender === author || (entry.payload["closePoll"] === true && options.mayModerate(entry.sender)))) add(entry)
    if (entry.payload.t === "reaction") {
      const key = `${entry.sender}|${target}|${String(entry.payload["emoji"])}`
      reactions.delete(key)
      reactions.set(key, entry)
    }
  }
  // The edits the vault let go when their message went to the archive.
  for (const item of [...items.values()]) {
    if (item.p["t"] !== "message") continue
    const edit = edicaoNoArquivo(options.amendments, { sender: item.a, payload: item.p } as unknown as StoredChatMessage)
    if (edit) add(edit)
  }
  for (const entry of reactions.values()) if (entry.payload["remove"] !== true) add(entry)
  return [...items.values()]
}
