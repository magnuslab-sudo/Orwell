import {
  LOOP_MAX,
  clearLoopHistory,
  countsTowardLoop,
  noteAutomaticReload,
  recentAutomaticReloads,
  recordReload,
  recordReloadLoop,
  type ReloadReason,
} from "./crashSignal.js"

export { LOOP_WINDOW_MS } from "./crashSignal.js"

/**
 * Every reload the app does goes through here (23/11/2026).
 *
 * Phones were seen in a loop: the page reloads by itself, opens the account
 * again, and reloads again. Nothing said why. Now:
 *
 * - The reason goes into the unclean-exit mark first (`recordReload`): a
 *   reload, automatic or asked for, is a clean end and sends nothing (1.3.32;
 *   1.3.30 sent every automatic one, and a normal handoff between tabs,
 *   "cedido", reached the bug queue).
 * - The loop breaker: the fourth automatic reload in two minutes is not done.
 *   A handoff to another tab ("cedido") is not counted and always reloads: it
 *   follows a tap in the other tab (`countsTowardLoop`).
 *   That one is kept as the `auto-reload` signal, with the reason from a closed
 *   list (`recordReloadLoop`), sent at the next start.
 *   The host shows the loop card (Error 145) instead (`onReloadLoop`). The
 *   card's button is a reload the person asks for: those always happen, and
 *   "loop-card" starts the automatic reload count again. The deaths on screen
 *   stay until a page lives in idle (`crashSignal.ts`, A-094).
 *
 * Every storage access is guarded (in `crashSignal.ts`): without storage the
 * reload still happens, and nothing throws.
 */

/** The browser's reload. An object, so tests can swap it (jsdom does not let you spy on `reload`). */
export const pageControl = { reload: (): void => window.location.reload() }

type LoopListener = (reason: ReloadReason) => void
const listeners = new Set<LoopListener>()
let blocked: ReloadReason | null = null

/** The host draws the loop card when an automatic reload is stopped. */
export function onReloadLoop(listener: LoopListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The automatic reload that was stopped on this page, if one was. */
export function reloadLoopBlocked(): ReloadReason | null {
  return blocked
}

/**
 * Reload the page, for `reason`. `false` when the loop breaker stopped it (an
 * automatic reload other than a handoff, the fourth in two minutes): the page stays, and the loop
 * card is asked for.
 */
export function reloadPage(reason: ReloadReason, now = Date.now()): boolean {
  if (countsTowardLoop(reason)) {
    if (blocked || recentAutomaticReloads(now).length >= LOOP_MAX) {
      if (!blocked) {
        blocked = reason
        recordReloadLoop(reason)
      }
      for (const listener of listeners) {
        try {
          listener(reason)
        } catch {
          // The card is help, not a second failure.
        }
      }
      return false
    }
    noteAutomaticReload(now)
  } else if (reason === "loop-card") {
    clearLoopHistory()
  }
  recordReload(reason)
  pageControl.reload()
  return true
}

/** For tests: a new page. `keepStorage` keeps the timestamps, as a real reload does. */
export function forgetReloads({ keepStorage = false }: { keepStorage?: boolean } = {}): void {
  blocked = null
  listeners.clear()
  if (!keepStorage) clearLoopHistory()
}
