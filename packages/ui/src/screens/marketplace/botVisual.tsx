import type { OfficialBotId } from "@enclave/protocol"

/**
 * Each official bot's tile (12/2026): a saturated gradient and a white glyph,
 * in the style of the Shortcuts tiles. The same in both themes: the tile is
 * its own surface.
 *
 * Both stops of every gradient keep white text at 4.5:1 or better (WCAG AA for
 * body text), measured in `botVisual.test.ts`. A new bot gets its colours here.
 */
export const BOT_COLOURS: Record<OfficialBotId, readonly [string, string]> = {
  rss: ["#c2410c", "#9a3412"],
  github: ["#6d28d9", "#4c1d95"],
  uptime: ["#047857", "#065f46"],
  welcome: ["#1d4ed8", "#be185d"],
}

/** The CSS custom properties a tile and the setup header read. */
export function botTileStyle(bot: OfficialBotId): React.CSSProperties {
  const [from, to] = BOT_COLOURS[bot]
  return { "--tile-from": from, "--tile-to": to } as React.CSSProperties
}

/** The bot's white glyph. Decorative: the name is always written next to it. */
export function BotGlyph({ bot, size = 28 }: { bot: OfficialBotId; size?: number }): React.JSX.Element {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  }
  if (bot === "rss") {
    return (
      <svg {...common}>
        <path d="M5 11a8 8 0 0 1 8 8" />
        <path d="M5 4a15 15 0 0 1 15 15" />
        <circle cx="6" cy="18" r="1.6" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  if (bot === "github") {
    // A generic branch: no brand mark.
    return (
      <svg {...common}>
        <circle cx="6" cy="5" r="2.2" />
        <circle cx="6" cy="19" r="2.2" />
        <circle cx="18" cy="8" r="2.2" />
        <path d="M6 7.2v9.6" />
        <path d="M18 10.2c0 4-6 3.2-11.2 7" />
      </svg>
    )
  }
  if (bot === "uptime") {
    return (
      <svg {...common}>
        <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M19 8v6M16 11h6" />
    </svg>
  )
}
