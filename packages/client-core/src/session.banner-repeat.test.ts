import { describe, expect, it } from "vitest"
import { ArmazemDeMedia } from "./armazem/armazem.js"
import { ArmazemEmMemoria } from "./armazem/emMemoria.js"
import { absorverPayload, mesmoTextoQueARef } from "./armazem/referencias.js"
import { mesmoEstado } from "./session.js"
import type { StoredPayload, VaultContents } from "./vault.js"

/**
 * A-022: a republished banner with an icon is a repeat.
 *
 * The cascade (`republishAuthority`) sends `space.meta` again with the icon
 * inflated to `inline` and the original `updatedAt`. The vault keeps that icon
 * as `{ ref }` since the media store (1.3.15). `#estadoRepetido` compared the two
 * field by field, so `ref` against `inline` was a difference, and every repeat
 * went through the queues, the vault write and the screen again.
 *
 * Below, the stored copy is made by the real absorption (`absorverPayload`)
 * into a real store, and compared with the payload as the wire carries it, with
 * the comparator `#estadoRepetido` uses.
 */

const PNG = Buffer.from(new Uint8Array(3_000).map((_, i) => (i * 7) % 256)).toString("base64")
const ICONE = `data:image/png;base64,${PNG}`

const banner = (icone: string, updatedAt = 1_700_000_000_000): StoredPayload => ({
  t: "space.meta",
  name: "Praça",
  topic: "a sala de todos",
  icon: { url: "", inline: icone, key: "", nonce: "", digest: "", kind: "image", name: "icon", mediaType: "image/png", byteLength: icone.length },
  updatedAt,
})

async function guardado(payload: StoredPayload): Promise<{ contents: VaultContents; guardado: StoredPayload }> {
  const armazem = new ArmazemDeMedia(new ArmazemEmMemoria(), null)
  await armazem.abrir()
  const contents = {} as VaultContents
  return { contents, guardado: absorverPayload(contents, payload, armazem) }
}

describe("a republished banner with an icon (A-022)", () => {
  it("a republished banner with an icon is a repeat", async () => {
    const { contents, guardado: noCofre } = await guardado(banner(ICONE))
    // What the vault holds: the icon by reference, no bytes.
    const icon = noCofre["icon"] as Record<string, unknown>
    expect(typeof icon["ref"]).toBe("string")
    expect(icon["inline"]).toBeUndefined()

    const mesmaMedia = (inline: string, ref: string): boolean => mesmoTextoQueARef(contents, inline, ref)
    expect(mesmoEstado(noCofre, banner(ICONE), mesmaMedia)).toBe(true)
  })

  it("a banner with another icon, name or stamp is not a repeat", async () => {
    const { contents, guardado: noCofre } = await guardado(banner(ICONE))
    const mesmaMedia = (inline: string, ref: string): boolean => mesmoTextoQueARef(contents, inline, ref)
    const outroPng = Buffer.from(new Uint8Array(3_000).map((_, i) => (i * 11) % 256)).toString("base64")
    expect(mesmoEstado(noCofre, banner(`data:image/png;base64,${outroPng}`), mesmaMedia)).toBe(false)
    expect(mesmoEstado(noCofre, { ...banner(ICONE), name: "Adro" }, mesmaMedia)).toBe(false)
    expect(mesmoEstado(noCofre, banner(ICONE, 1_700_000_000_001), mesmaMedia)).toBe(false)
    // The same bytes under another prefix are another text: never the same reference.
    expect(mesmoEstado(noCofre, banner(`data:image/jpeg;base64,${PNG}`), mesmaMedia)).toBe(false)
  })

  it("a reference the store does not know is never the same", async () => {
    const { guardado: noCofre } = await guardado(banner(ICONE))
    const vazio = {} as VaultContents
    expect(mesmoEstado(noCofre, banner(ICONE), (inline, ref) => mesmoTextoQueARef(vazio, inline, ref))).toBe(false)
  })

  it("a non-canonical icon text is matched by the address of its text", async () => {
    const torto = `data:image/png;charset=x;base64,${PNG}`
    const { contents, guardado: noCofre } = await guardado(banner(torto))
    const mesmaMedia = (inline: string, ref: string): boolean => mesmoTextoQueARef(contents, inline, ref)
    expect(mesmoEstado(noCofre, banner(torto), mesmaMedia)).toBe(true)
    expect(mesmoEstado(noCofre, banner(ICONE), mesmaMedia)).toBe(false)
  })
})
