import { beforeEach, describe, expect, it, vi } from "vitest"
import { EXPLORE_ICON_BYTES, iconDataUrlOfBytes, iconSource, iconAlreadySynced, iconForExplore, listingIcon, markIconSynced } from "./exploreIcon.js"

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const large = (type: string): string => `data:${type};base64,${"A".repeat(Math.ceil((EXPLORE_ICON_BYTES + 1024) / 3) * 4)}`

describe("the icon of a community as Explore takes it", () => {
  beforeEach(() => localStorage.clear())

  it("no icon gives none, and a small PNG, JPEG or WebP goes as it is, with nothing drawn", async () => {
    const draw = vi.fn()
    expect(await iconForExplore(undefined, { draw })).toBeNull()
    expect(await iconForExplore(PNG, { draw })).toBe(PNG)
    expect(draw).not.toHaveBeenCalled()
  })

  it("a GIF, a blob URL and a large image are drawn again as a small still image", async () => {
    const draw = vi.fn(async (_url: string, _side: number, _type: string, _quality: number) => PNG)
    expect(await iconForExplore("data:image/gif;base64,R0lGODlhAQABAAAAACw=", { draw })).toBe(PNG)
    expect(await iconForExplore("blob:https://orwell.example/1", { draw })).toBe(PNG)
    expect(await iconForExplore(large("image/png"), { draw })).toBe(PNG)
    expect(draw).toHaveBeenCalledTimes(3)
    expect(draw).toHaveBeenCalledWith("blob:https://orwell.example/1", 128, "image/webp", 0.85)
  })

  it("an image still too large is drawn lighter; one that never fits, or cannot be read, gives none", async () => {
    const weights = [large("image/webp"), large("image/webp"), PNG]
    const requests: [string, number][] = []
    const draw = async (_url: string, _side: number, type: string, quality: number): Promise<string> => {
      requests.push([type, quality])
      return weights.shift()!
    }
    expect(await iconForExplore("blob:a", { draw })).toBe(PNG)
    expect(requests).toEqual([["image/webp", 0.85], ["image/webp", 0.6], ["image/jpeg", 0.8]])
    expect(await iconForExplore("blob:b", { draw: async () => large("image/jpeg") })).toBeNull()
    // An engine that answers with another type (SVG never comes out of a canvas, but nothing else passes either).
    expect(await iconForExplore("blob:c", { draw: async () => "data:image/svg+xml;base64,PHN2Zy8+" })).toBeNull()
    expect(await iconForExplore("blob:d", { draw: async () => Promise.reject(new Error("unreadable")) })).toBeNull()
  })

  it("the icon's bytes from the media store give the inline form back, letter for letter; another kind of image gives none", () => {
    const bytes = Uint8Array.from(atob(PNG.split(",")[1]!), (c) => c.charCodeAt(0))
    expect(iconDataUrlOfBytes(bytes)).toBe(PNG)
    const jpeg = iconDataUrlOfBytes(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2))
    expect(jpeg?.startsWith("data:image/jpeg;base64,")).toBe(true)
    const webp = iconDataUrlOfBytes(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))
    expect(webp?.startsWith("data:image/webp;base64,")).toBe(true)
    expect(iconDataUrlOfBytes(new TextEncoder().encode("GIF89a"))).toBeNull()
    expect(iconDataUrlOfBytes(new Uint8Array())).toBeNull()
  })

  it("the device remembers which icon it brought to a listing, per account and community", () => {
    expect(iconSource({})).toBe("")
    expect(iconSource({ icon: "blob:x", iconRef: "ref1" })).toBe("ref1")
    expect(iconSource({ icon: PNG })).not.toBe(iconSource({ icon: `${PNG.slice(0, -4)}AAA=` }))
    expect(iconAlreadySynced("@ana:o", "!c:o", "ref1")).toBe(false)
    markIconSynced("@ana:o", "!c:o", "ref1")
    expect(iconAlreadySynced("@ana:o", "!c:o", "ref1")).toBe(true)
    expect(iconAlreadySynced("@ana:o", "!c:o", "ref2")).toBe(false)
    expect(iconAlreadySynced("@bruno:o", "!c:o", "ref1")).toBe(false)
  })
})

describe("the icon of a listing, read one way (C-5)", () => {
  it("inline first and from the store later: the same bytes, so the listing is published once", async () => {
    const draw = async (): Promise<string> => "data:image/webp;base64,UklGRg=="
    const bytes = Uint8Array.from(atob(PNG.slice(PNG.indexOf(",") + 1)), (c) => c.charCodeAt(0))
    const read = vi.fn(async () => bytes)
    const inline = await listingIcon({ icon: PNG }, read, { draw })
    // What the interface holds after a while: the reference, and a `blob:` URL of the thumbnail.
    const stored = await listingIcon({ icon: "blob:thumbnail", iconRef: "sha" }, read, { draw })
    expect(stored).toBe(inline)
    expect(read).toHaveBeenCalledExactlyOnceWith("sha")
  })

  it("a store that cannot give the bytes falls back to the drawn icon; no icon is null", async () => {
    const draw = async (): Promise<string> => PNG
    expect(await listingIcon({ icon: "blob:x", iconRef: "sha" }, async () => null, { draw })).toBe(PNG)
    expect(await listingIcon({ icon: "blob:x", iconRef: "sha" }, async () => Promise.reject(new Error("offline")), { draw })).toBe(PNG)
    expect(await listingIcon(undefined, undefined, { draw })).toBeNull()
  })
})
