import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * A chunk that fails to load is asked for again (1.4.17).
 *
 * The emoji catalogue is a chunk of its own. After a deploy, a tab of the old
 * version asks for a file that is no longer there, and the import rejects. The
 * rejected promise was kept: the picker never opened again until a reload, and
 * said nothing.
 */
afterEach(() => vi.resetModules())

describe("carregarCatalogo", () => {
  it("a first load that fails does not stick: the second try loads", async () => {
    const { carregarCatalogo } = await import("./EmojiPicker.js")
    const catalogo = { EMOJI: [] } as never
    const importar = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module")).mockResolvedValue(catalogo)
    await expect(carregarCatalogo(importar)).rejects.toThrow("Failed to fetch")
    await expect(carregarCatalogo(importar)).resolves.toBe(catalogo)
    expect(importar).toHaveBeenCalledTimes(2)
  })

  it("a load that worked is not asked for again", async () => {
    const { carregarCatalogo } = await import("./EmojiPicker.js")
    const catalogo = { EMOJI: [] } as never
    const importar = vi.fn().mockResolvedValue(catalogo)
    await carregarCatalogo(importar)
    await carregarCatalogo(importar)
    expect(importar).toHaveBeenCalledTimes(1)
  })
})
