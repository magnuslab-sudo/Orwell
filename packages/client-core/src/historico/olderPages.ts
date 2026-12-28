import { edicaoNoArquivo, REMETENTES_DE_LAPIDE_MAX, type EmendasArquivadas, type EstadoDoHistorico, type StoredChatMessage, type VaultContents } from "../vault.js"
import { entradaDoIrmaoNoEsquema, entradaValida, semMediaPesada, TECTOS_DO_HISTORICO, type InflarParaOIrmao } from "./conteudo.js"

/*
  The conversation past the vault cap, from a device of the account to another (Q-4).

  The history between devices read the vault only: 400 messages per channel. The
  older ones, up to 20 000 in the archive (`armazem/conversaArquivada.ts`), stayed
  on the first device, the bar reached the end, and nothing said so.

  A requester since 1.4.20 says so in `hi` (`ol`), and only then the inventory
  carries, per channel, how many older entries there are (`o`). They come in one
  request at a time (`older`), newest first, after the text of every channel. A
  sibling before 1.4.20 never offers them, and is never asked.
*/

/** What one device holds past the vault cap in a channel. */
export interface OlderOffer {
  /** How many entries. */
  n: number
  /** The oldest page (its blob), so the same offer is not taken twice. */
  f: string
}

/** An answer to `older`: entries oldest first, what is needed to read them, and where to go on. */
export interface OlderPage {
  c: string
  e: StoredChatMessage[]
  /** The cursor of the next request; `null` at the end. */
  next: string | null
  /** The deletions and edits the ledger let go, of these entries only. */
  m?: EmendasArquivadas
  /** Entries that could not be sent. */
  p?: number
}

export function olderOffer(contents: VaultContents, channel: string): OlderOffer | undefined {
  const pages = contents.arquivoDaConversa?.[channel] ?? []
  const n = (contents.porArquivar?.[channel]?.length ?? 0) + pages.reduce((sum, page) => sum + page.n, 0)
  return n > 0 ? { n, f: pages[0]?.sha ?? "" } : undefined
}

const sendersOf = (kept: string | string[] | undefined): string[] => (typeof kept === "string" ? [kept] : (kept ?? []))
/** Past this much JSON in one answer, media leaves the lines: a page of a hundred photos is one answer. */
const ANSWER_MEDIA_MAX = 384 * 1024
const idOf = (entry: StoredChatMessage): string => (typeof entry.payload["id"] === "string" ? (entry.payload["id"] as string) : "")

/**
 * The pages before `cursor` (a page's `sha`; `null`: from the newest, with what
 * still waits for a page), as many as fit one answer. By `sha` and not by position:
 * the archive grows at the end while the transfer runs. `null`: no such page here.
 */
export async function olderPageOf(
  contents: VaultContents,
  channel: string,
  cursor: string | null,
  inflate: InflarParaOIrmao,
  readPage: (channel: string, index: number) => Promise<StoredChatMessage[]>,
): Promise<OlderPage | null> {
  const index = [...(contents.arquivoDaConversa?.[channel] ?? [])]
  const amendments = contents.emendasArquivadas?.[channel]
  let at = cursor === null ? index.length : index.findIndex((page) => page.sha === cursor)
  // A cursor of another device, or of a page that left: "nothing more" would be a lie.
  if (at < 0) return null
  let lost = 0
  let bytes = 0
  const chunks: StoredChatMessage[][] = []
  const kept: EmendasArquivadas = { apagadas: {}, edicoes: {} }
  const take = async (entries: readonly StoredChatMessage[]): Promise<void> => {
    const chunk: StoredChatMessage[] = []
    for (const entry of entries) {
      const id = idOf(entry)
      const deletedBy = sendersOf(amendments?.apagadas[id])
      // Deleted by its author: its text does not travel.
      if (entry.herdado || deletedBy.includes(entry.sender)) continue
      try {
        const limit = bytes > ANSWER_MEDIA_MAX ? 0 : TECTOS_DO_HISTORICO.mediaComOTexto
        const { payload } = semMediaPesada(await inflate.payload(entry.payload, { maxCaracteres: limit }), limit)
        const copy = { ...entry, payload }
        bytes += JSON.stringify(copy).length
        chunk.push(copy)
      } catch {
        lost += 1
        continue
      }
      if (deletedBy.length > 0) kept.apagadas[id] = deletedBy
      const edit = edicaoNoArquivo(amendments, entry)
      if (edit) kept.edicoes[`${id}|${entry.sender}`] = edit
    }
    chunks.unshift(chunk)
  }
  if (cursor === null) await take(contents.porArquivar?.[channel] ?? [])
  while (at > 0 && bytes < TECTOS_DO_HISTORICO.bytesPorPagina) {
    at -= 1
    // Read by its place now: the oldest page may have left meanwhile.
    const now = contents.arquivoDaConversa?.[channel]?.findIndex((page) => page.sha === index[at]!.sha) ?? -1
    try {
      await take(await readPage(channel, now))
    } catch {
      lost += index[at]!.n
    }
  }
  return {
    c: channel,
    e: chunks.flat(),
    next: at > 0 ? index[at]!.sha : null,
    ...(Object.keys(kept.apagadas).length > 0 || Object.keys(kept.edicoes).length > 0 ? { m: kept } : {}),
    ...(lost > 0 ? { p: lost } : {}),
  }
}

/** The answer, read as what it is: from another device, so checked entry by entry. `null`: not an answer. */
export function readOlderPage(raw: unknown, channel: string): OlderPage | null {
  if (typeof raw !== "object" || raw === null) return null
  const page = raw as OlderPage
  if (page.c !== channel || !Array.isArray(page.e) || (page.next !== null && (typeof page.next !== "string" || page.next.length > 128))) return null
  const e = page.e.filter((entry) => entradaValida(entry) && entry.payload.t === "message" && entradaDoIrmaoNoEsquema(entry))
  const m: EmendasArquivadas = { apagadas: {}, edicoes: {} }
  const ids = new Set(e.map(idOf))
  for (const [id, senders] of Object.entries(page.m?.apagadas ?? {})) {
    const list = sendersOf(senders).filter((who) => typeof who === "string").slice(0, REMETENTES_DE_LAPIDE_MAX)
    if (ids.has(id) && list.length > 0) m.apagadas[id] = list
  }
  for (const edit of Object.values(page.m?.edicoes ?? {})) {
    if (!entradaValida(edit) || edit.payload.t !== "edit" || !entradaDoIrmaoNoEsquema(edit)) continue
    const target = String(edit.payload["target"])
    if (ids.has(target)) m.edicoes[`${target}|${edit.sender}`] = edit
  }
  const lost = typeof page.p === "number" && Number.isSafeInteger(page.p) && page.p > 0 ? page.p : 0
  return { c: channel, e, next: page.next, m, p: lost + (page.e.length - e.length) }
}

/** Who said what: how the same line is told from another copy of it. */
export function lineKey(entry: StoredChatMessage): string {
  return `${entry.sender}|${idOf(entry)}`
}

/** What this device lets go too: joined to its own, never over it. Inside a vault write. */
export function joinAmendments(contents: VaultContents, channel: string, came: EmendasArquivadas): void {
  if (Object.keys(came.apagadas).length === 0 && Object.keys(came.edicoes).length === 0) return
  contents.emendasArquivadas ??= {}
  const own = (contents.emendasArquivadas[channel] ??= { apagadas: {}, edicoes: {} })
  for (const [id, senders] of Object.entries(came.apagadas)) {
    own.apagadas[id] = [...new Set([...sendersOf(own.apagadas[id]), ...sendersOf(senders)])].slice(0, REMETENTES_DE_LAPIDE_MAX)
  }
  for (const [key, edit] of Object.entries(came.edicoes)) {
    const mine = own.edicoes[key]
    // The later one by the server's order, as the ledger keeps them.
    if (!mine || mine.seq < edit.seq) own.edicoes[key] = edit
  }
}

/** A forgotten channel: if this device is in it again, nothing says it already took its past. */
export function forgetTransfersOf(state: EstadoDoHistorico, channel: string): void {
  if (state.plano?.older) delete state.plano.older[channel]
  if (state.olderTaken) delete state.olderTaken[channel]
  if (state.retry) {
    delete state.retry[channel]
    delete state.retry[`older|${channel}`]
  }
  const items = state.retryFiles?.items.filter((item) => !("c" in item) || item.c !== channel)
  if (state.retryFiles && items) {
    if (items.length > 0) state.retryFiles.items = items
    else delete state.retryFiles
  }
}
