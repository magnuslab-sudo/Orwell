/*
  Small shared types and helpers of the session (D9 split, stage E12), moved
  from `session.ts` as they were so the modules beside it can use them
  without importing the session. `session.ts` re-exports the public ones.
*/

/**
 * A commit from us, assembled but not yet applied.
 *
 * It stays this way until the server confirms, the echo with our `ref`. See
 * `#publicarCommit`, which explains why applying it early broke the room.
 */
/** How the channel-state cascade goes out. See `#enviarCascata`. */
export interface OpcoesDaCascata {
  /** In pieces, with a turn for the page between them (hotfix 1.3.14). */
  emPedacos?: boolean
}

/** What a join cascade says (`republishAuthority`, `republishRooms`). See `#arrumarParaQuemEntrou`. */
export const TIPOS_DA_CASCATA: ReadonlySet<string> = new Set(["room.created", "role.define", "role.assign", "space.meta", "channel.meta", "channel.category"])

/**
 * Runs `fn` when the page is idle, and at the latest after `tectoMs`
 * (hotfix 1.3.14). Where there is no `requestIdleCallback` (Node, which is
 * also the desktop main process, and WebKit), it runs at once: the caller
 * already waited with a timer.
 */
export function quandoOcioso(fn: () => void, tectoMs: number): void {
  const pedir = (globalThis as { requestIdleCallback?: (cb: () => void, opcoes?: { timeout: number }) => number }).requestIdleCallback
  if (typeof pedir === "function") pedir(() => fn(), { timeout: tectoMs })
  else fn()
}

/**
 * The built-in role: gives the four responsibilities, plus the one to manage
 * roles.
 *
 * It is not defined or deleted, and is what keeps channels created before named
 * roles working without any migration, the admin list in the old format reads
 * as who has this role.
 */
export const ADMIN_ROLE = "admin"
