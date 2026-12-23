import type { MarketplaceTheme } from "./catalogue.js"
import type { OfficialBotId } from "@enclave/protocol"
import { GITHUB_LOGO_WHITE } from "./githubLogo.js"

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
  // The GitHub bot's photo colour (F19, 1.4.17): the tile matches it.
  github: ["#24292f", "#24292f"],
  uptime: ["#047857", "#065f46"],
  welcome: ["#1d4ed8", "#be185d"],
}

/**
 * The colours of a theme's tile (1.4.11): the theme's own sky, dark enough for
 * white text (AA) on every stop. `--tile-via` is the middle stop.
 */
export const THEME_COLOURS: Record<MarketplaceTheme, readonly [string, string, string]> = {
  aurora: ["#0f766e", "#6d28d9", "#be185d"],
}

/** The CSS custom properties of a theme's tile. */
export function themeTileStyle(theme: MarketplaceTheme): React.CSSProperties {
  const [from, via, to] = THEME_COLOURS[theme]
  return { "--tile-from": from, "--tile-via": via, "--tile-to": to } as React.CSSProperties
}

/** The theme's white glyph: a sky with a band of light. Decorative. */
export function ThemeGlyph({ size = 28 }: { size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable={false}>
      <path d="M3 15c3-6 6-9 9-9s5 2 9 0" />
      <path d="M3 19c3-4 6-6 9-6s5 1.5 9 0" />
      <circle cx="18" cy="5" r="1" fill="currentColor" stroke="none" />
      <circle cx="6" cy="6" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** The CSS custom properties a tile and the setup header read. */
export function botTileStyle(bot: OfficialBotId): React.CSSProperties {
  const [from, to] = BOT_COLOURS[bot]
  return { "--tile-from": from, "--tile-to": to } as React.CSSProperties
}

/**
 * The bot's white glyph. Decorative: the name is always written next to it.
 * The GitHub bot shows the GitHub logo instead, with alt "GitHub".
 */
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
    // The GitHub mark itself (F19, 1.4.17), white, as the founder asked.
    return <img src={GITHUB_LOGO_WHITE} alt="GitHub" width={size} height={size} draggable={false} />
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
