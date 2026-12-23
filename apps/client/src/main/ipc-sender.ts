import { PEDIDO_MAL_FORMADO } from "./canais.js"

/**
 * Every request to the main process comes from the app window (R1-48, 1.4.17).
 *
 * `ipcMain` handlers answer any `webContents` of the session. Only the app
 * window has the bridge that calls them today, so nothing else reaches them.
 * This makes that a rule and not an accident: a later window with a wrong
 * preload, or a frame that is not the app, gets the refusal every malformed
 * request gets, and the handler does not run.
 *
 * The window is read at each request. A destroyed window throws on
 * `webContents`: that is a refusal too.
 */
export function onlyFromWindow<E extends { sender: unknown }, A extends unknown[], R>(
  window: { readonly webContents: unknown },
  handler: (event: E, ...args: A) => R,
): (event: E, ...args: A) => R {
  return (event, ...args) => {
    let expected: unknown
    try {
      expected = window.webContents
    } catch {
      expected = undefined
    }
    if (expected === undefined || event.sender !== expected) throw new Error(PEDIDO_MAL_FORMADO, { cause: { sender: "not the app window" } })
    return handler(event, ...args)
  }
}
