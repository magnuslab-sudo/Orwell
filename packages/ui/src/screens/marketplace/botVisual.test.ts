import { describe, expect, it } from "vitest"
import { OFFICIAL_BOT_IDS } from "@enclave/protocol"
import { BOT_COLOURS, THEME_COLOURS } from "./botVisual.js"

/** Relative luminance (WCAG 2.x) of a #rrggbb colour. */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

const againstWhite = (hex: string): number => 1.05 / (luminance(hex) + 0.05)

describe("the bot tiles (12/2026)", () => {
  it("every official bot has its own colours", () => {
    expect(Object.keys(BOT_COLOURS).sort()).toEqual([...OFFICIAL_BOT_IDS].sort())
    const firsts = OFFICIAL_BOT_IDS.map((bot) => BOT_COLOURS[bot][0])
    expect(new Set(firsts).size).toBe(firsts.length)
  })

  it("white text on both stops of every gradient is AA (4.5:1 or better)", () => {
    for (const bot of OFFICIAL_BOT_IDS) {
      for (const stop of BOT_COLOURS[bot]) expect(againstWhite(stop), `${bot} ${stop}`).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe("the theme tiles (1.4.11)", () => {
  it("white text on every stop of a theme's gradient is AA, and no theme reuses a bot's first colour", () => {
    const botFirsts = new Set(OFFICIAL_BOT_IDS.map((bot) => BOT_COLOURS[bot][0]))
    for (const [theme, stops] of Object.entries(THEME_COLOURS)) {
      expect(stops.length, theme).toBeGreaterThanOrEqual(2)
      for (const stop of stops) expect(againstWhite(stop), `${theme} ${stop}`).toBeGreaterThanOrEqual(4.5)
      expect(botFirsts.has(stops[0]!), theme).toBe(false)
    }
  })
})
