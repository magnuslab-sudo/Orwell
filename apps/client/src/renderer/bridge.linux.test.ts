import { afterEach, describe, expect, it, vi } from "vitest"
import { NO_OVERLAY_ARGUMENT } from "../main/linux-session.js"

/** The real preload: what it exposes with and without the argument of a Wayland session. */
const exposed = vi.hoisted(() => ({ host: {} as Record<string, unknown> }))
vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: (_name: string, host: Record<string, unknown>) => (exposed.host = host) },
  ipcRenderer: { on: vi.fn(), send: vi.fn(), invoke: vi.fn(), removeListener: vi.fn() },
  webUtils: { getPathForFile: () => "" },
}))

async function load(args: string[]): Promise<Record<string, unknown>> {
  const before = process.argv
  process.argv = [...before, ...args]
  vi.resetModules()
  try {
    await import("../preload/index.js")
  } finally {
    process.argv = before
  }
  return exposed.host
}

describe("the game overlay in the preload", () => {
  afterEach(() => vi.resetModules())

  it("is offered, except in a Wayland session", async () => {
    expect(Object.keys((await load([]))["overlay"] as object).sort()).toEqual(["alternar", "caras", "estado", "preferencias", "repor"])
    const wayland = await load([NO_OVERLAY_ARGUMENT])
    expect("overlay" in wayland).toBe(false)
    expect(wayland["atalhosGlobais"]).toBeDefined()
  })
})
