import type { LoadOlderResult } from "../historico/membros.js"
import type { OlderPage } from "../salaPublica.js"
import type { VaultContents } from "../vault.js"
import { entradasDoCanal } from "../vault.js"

/**
 * "Load older" in the public room (1.4.7, U2). The public room has no MLS
 * group, so the members' past (`HistoricoDosMembros`) never served it: the
 * page back comes from the room's own log (`SalaPublica.antes`), behind the
 * same session call the interface already makes.
 */

/** A page back as the interface reads it: `failed` says so, `end` only when the server has nothing older. */
export function loadOlderResultOf(page: OlderPage): LoadOlderResult {
  if (page.failed) return { outcome: "failed", lines: 0 }
  if (page.applied > 0 || page.more) return { outcome: "loaded", lines: page.applied }
  return { outcome: "end", lines: 0 }
}

/** The kinds of the conversation: state keeps its old `seq` and would stop the paging there. */
const DA_CONVERSA: ReadonlySet<string> = new Set(["message", "edit", "redact", "reaction", "post", "post.comment", "post.reaction"])

/**
 * The oldest log `seq` of a conversation entry this device holds in the
 * channel: the history and what waits for an archive page. Inherited entries
 * (pairing) do not count: another device read them. `undefined`: none.
 *
 * Archive pages do not say their `seq`: a page back can bring again lines that
 * sit in the archive. The interface drops those it already shows.
 */
export function oldestHeldLine(contents: VaultContents, canal: string): number | undefined {
  let oldest: number | undefined
  for (const entry of [...entradasDoCanal(contents, canal), ...(contents.porArquivar?.[canal] ?? [])]) {
    if (entry.seq < 0 || entry.herdado || !DA_CONVERSA.has(entry.payload.t)) continue
    if (oldest === undefined || entry.seq < oldest) oldest = entry.seq
  }
  return oldest
}
