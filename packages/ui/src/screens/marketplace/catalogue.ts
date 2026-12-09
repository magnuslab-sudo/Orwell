import type { Tema } from "../../tema-cedo.js"
import { OFFICIAL_BOT_IDS, OFFICIAL_BOT_MANIFESTS, type OfficialBotId, type OfficialBotManifest, type OfficialBotRuntime } from "@enclave/protocol"

/**
 * The Marketplace's data model: sections and items.
 *
 * A section is a tab of the Marketplace. Its `scope` says what it changes:
 * a community (bots, emoji packs, templates) or the person's own account
 * (themes). `status` says whether it is live or only announced. A new section
 * is one line here and, when it goes live, one component in `Marketplace.tsx`.
 *
 * An item is one thing a person can add. `entitlement` is how the item is
 * obtained. Everything is free today, and the screen never shows it; a paid
 * kind joins the union later without a change to the items or the cards.
 */
export type MarketplaceScope = "community" | "account"
export type MarketplaceSectionId = "featured" | "bots" | "themes" | "emojis" | "community"

export interface MarketplaceSection {
  id: MarketplaceSectionId
  /** "mixed" for a section that collects items of other sections (Featured). */
  scope: MarketplaceScope | "mixed"
  status: "live" | "coming-soon"
}

/** The tabs, in order. The first is the default. */
export const MARKETPLACE_SECTIONS: readonly MarketplaceSection[] = [
  { id: "featured", scope: "mixed", status: "live" },
  { id: "bots", scope: "community", status: "live" },
  { id: "themes", scope: "account", status: "live" },
  { id: "emojis", scope: "community", status: "coming-soon" },
  { id: "community", scope: "community", status: "coming-soon" },
]

export type Entitlement = { kind: "free" }

/**
 * What the account (or a community) has paid for. Nothing is paid today, so
 * every field is false for everyone; turning one on later is a data change
 * plus the payment flow, not a change to the screens.
 */
export interface MarketplaceEntitlements {
  /** "Host on our servers" for bots. */
  hostedBots: boolean
}

export const NO_ENTITLEMENTS: MarketplaceEntitlements = { hostedBots: false }

/** Whether this runtime can be chosen: running on this device is always free. */
export function runtimeAvailable(runtime: OfficialBotRuntime, entitlements: MarketplaceEntitlements): boolean {
  return runtime === "local" || entitlements.hostedBots
}

export interface MarketplaceItemBase {
  id: string
  section: Exclude<MarketplaceSectionId, "featured">
  /** Shown in Featured. The curation is this flag, in code, for now. */
  featured: boolean
  official: boolean
  entitlement: Entitlement
}

export interface BotItem extends MarketplaceItemBase {
  kind: "bot"
  section: "bots"
  bot: OfficialBotId
  manifest: OfficialBotManifest
}

/** The themes the Marketplace offers. Dark, Light and System stay in Settings. */
export type MarketplaceTheme = Extract<Tema, "aurora">

/** A colour theme of this device (1.4.11). Applying it is a device choice, never sent to the account. */
export interface ThemeItem extends MarketplaceItemBase {
  kind: "theme"
  section: "themes"
  theme: MarketplaceTheme
}

/** Every item kind. Emoji packs and templates join this union when they go live. */
export type MarketplaceItem = BotItem | ThemeItem

const BOT_ITEMS: readonly BotItem[] = OFFICIAL_BOT_IDS.map(
  (bot): BotItem => ({
    id: `bot:${bot}`,
    kind: "bot",
    section: "bots",
    bot,
    manifest: OFFICIAL_BOT_MANIFESTS[bot],
    featured: true,
    official: true,
    entitlement: { kind: "free" },
  }),
)

const THEME_ITEMS: readonly ThemeItem[] = [
  { id: "theme:aurora", kind: "theme", section: "themes", theme: "aurora", featured: false, official: true, entitlement: { kind: "free" } },
]

export const MARKETPLACE_ITEMS: readonly MarketplaceItem[] = [...BOT_ITEMS, ...THEME_ITEMS]

/** The items of one tab. Featured collects the featured items of the live sections. */
export function itemsOf(section: MarketplaceSectionId, items: readonly MarketplaceItem[] = MARKETPLACE_ITEMS): MarketplaceItem[] {
  if (section === "featured") {
    const live = new Set(MARKETPLACE_SECTIONS.filter((s) => s.status === "live").map((s) => s.id))
    return items.filter((item) => item.featured && live.has(item.section))
  }
  return items.filter((item) => item.section === section)
}
