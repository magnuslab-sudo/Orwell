// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { PEDIDO_MAL_FORMADO } from "./canais.js"
import { onlyFromWindow } from "./ipc-sender.js"

/**
 * Every request to the main process comes from the app window (R1-48).
 *
 * The handlers are registered once, for every `webContents` of the session.
 * Today only the app window has the bridge that calls them; a later window
 * (a preview, an overlay with a wrong preload) must not reach them by mistake.
 */
describe("a request to the main process names its sender (R1-48)", () => {
  const contents = { id: 1 }
  const window = { webContents: contents }

  it("a request from the app window runs, with its arguments", () => {
    const handler = vi.fn((_event: { sender: unknown }, a: string, b: number) => `${a}:${b}`)
    expect(onlyFromWindow(window, handler)({ sender: contents }, "x", 2)).toBe("x:2")
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it("a request from another sender is refused, and the handler does not run", () => {
    const handler = vi.fn(() => "secret")
    const guarded = onlyFromWindow(window, handler)
    expect(() => guarded({ sender: { id: 2 } })).toThrow(PEDIDO_MAL_FORMADO)
    expect(() => guarded({ sender: undefined })).toThrow(PEDIDO_MAL_FORMADO)
    expect(handler).not.toHaveBeenCalled()
  })

  it("the window is read at each request: a destroyed window refuses and does not throw another error", () => {
    const gone = {
      get webContents(): unknown {
        throw new Error("Object has been destroyed")
      },
    }
    const handler = vi.fn()
    expect(() => onlyFromWindow(gone, handler)({ sender: contents })).toThrow(PEDIDO_MAL_FORMADO)
    expect(handler).not.toHaveBeenCalled()
  })
})
