import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/*
  The cards of the feed skip layout and paint off screen (`content-visibility: auto`).
  WebKit also left the content of a card out of the hit test right after the focus left
  it, and it does not focus a button on a mouse press: after Escape gave the focus back
  to a post's "…", the press went to the "…" and the click went to the card (the open
  point of 1.4.16). A card under the pointer or with the focus is always drawn, so it is
  never skipped while a person acts on it. `scripts/e2e-post-menu-press.mjs` proves it
  in the three engines.
*/
// The path in a variable: a literal in `new URL(..., import.meta.url)` is turned into an asset address by the bundler.
const sheet = "./vistasDoFeed.css"
const css = readFileSync(fileURLToPath(new URL(sheet, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

describe("the windowing of the feed and a card a person acts on", () => {
  it("cards and tiles are skipped off screen", () => {
    expect(css).toMatch(/\.feed \.card\.post,\s*\.ladrilho \{\s*content-visibility: auto;/)
  })

  it.each([".feed .card.post", ".ladrilho"])("%s under the pointer or with the focus is always drawn", (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const rule = new RegExp(`([^{}]*${escaped}:hover[^{}]*)\\{\\s*content-visibility: visible;\\s*\\}`).exec(css)?.[1] ?? ""
    expect(rule).toContain(`${selector}:hover`)
    expect(rule).toContain(`${selector}:focus-within`)
    // After the rule that skips, or it would not win.
    expect(css.indexOf("content-visibility: visible")).toBeGreaterThan(css.indexOf("content-visibility: auto"))
  })
})
