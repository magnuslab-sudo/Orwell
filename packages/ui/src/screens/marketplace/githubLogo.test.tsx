import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { AddBotDialog } from "./AddBotDialog.js"
import { BotTile } from "./BotCard.js"
import { strings } from "../../strings.js"
import { BOT_COLOURS } from "./botVisual.js"
import { MARKETPLACE_ITEMS, NO_ENTITLEMENTS, type BotItem } from "./catalogue.js"

afterEach(cleanup)

/** The mark as the package ships it: the one path of `assets/bots/github.svg`. */
const MARK_PATH = /<path d="([^"]+)"/.exec(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../assets/bots/github.svg"), "utf8"))![1]!

const item = (bot: BotItem["bot"]): BotItem => MARKETPLACE_ITEMS.find((i): i is BotItem => i.kind === "bot" && i.bot === bot)!

/** The logo an `img` shows, decoded from its data URL. */
const svgOf = (img: HTMLElement): string => decodeURIComponent(img.getAttribute("src")!.replace(/^data:image\/svg\+xml,/, ""))

/** F19 (1.4.17): the GitHub bot shows the GitHub mark, unchanged, wherever its tile is. */
describe("the GitHub logo on the GitHub bot", () => {
  it("the Marketplace tile shows the logo, with alt GitHub, the mark's own path, in white", () => {
    render(<BotTile item={item("github")} onOpen={() => {}} />)
    const tile = screen.getByRole("button")
    const logo = within(tile).getByAltText("GitHub")
    expect(logo.tagName).toBe("IMG")
    expect(logo.getAttribute("src")).toMatch(/^data:image\/svg\+xml,/)
    const svg = svgOf(logo)
    expect(svg).toContain(`d="${MARK_PATH}"`)
    expect(svg).toMatch(/<svg [^>]*fill="#ffffff"/)
    // The button's name stays the bot's name.
    expect(tile.getAttribute("aria-labelledby")).toBeTruthy()
  })

  it("the add dialog shows the logo in its header", () => {
    render(
      <AddBotDialog
        item={item("github")}
        communities={[{ channel: "c1", name: "Workshop", canAdd: true, rooms: [{ room: "geral", name: "geral" }], roles: [] }]}
        save={async () => {}}
        entitlements={NO_ENTITLEMENTS}
        onClose={() => {}}
      />,
    )
    const logo = screen.getByAltText("GitHub")
    expect(logo.closest(".marketplace-header-tile")).not.toBeNull()
    expect(svgOf(logo)).toContain(`d="${MARK_PATH}"`)
  })

  it("the GitHub bot's tile is #24292f, like its photo", () => {
    expect(BOT_COLOURS.github).toEqual(["#24292f", "#24292f"])
  })

  const dialog = (avatarDataUrl?: string) =>
    render(
      <AddBotDialog
        item={item("github")}
        communities={[{ channel: "c1", name: "Workshop", canAdd: true, rooms: [{ room: "geral", name: "geral" }], roles: [] }]}
        save={async () => {}}
        editing={{
          entry: { bot: "github", channel: "c1", name: "GitHub", runtime: "local", rooms: ["geral"], settings: { repos: [{ repo: "owner/app", events: ["releases"] }] } } as never,
          ...(avatarDataUrl ? { avatarDataUrl } : {}),
        }}
        entitlements={NO_ENTITLEMENTS}
        onClose={() => {}}
      />,
    )

  it("edit with no chosen photo: the preview shows the logo as the default, and there is no Remove", () => {
    const { container } = dialog()
    const preview = container.querySelector(".marketplace-photo-preview")!
    expect(preview.tagName).toBe("IMG")
    expect(preview.classList.contains("marketplace-photo-default")).toBe(true)
    expect(svgOf(preview as HTMLElement)).toContain(`d="${MARK_PATH}"`)
    expect(screen.queryByRole("button", { name: strings.marketplace.form.removePhoto })).toBeNull()
  })

  it("edit with a chosen photo: the photo, and Remove", () => {
    const photo = "data:image/png;base64,iVBORw0KGgo="
    const { container } = dialog(photo)
    const preview = container.querySelector(".marketplace-photo-preview")!
    expect(preview.getAttribute("src")).toBe(photo)
    expect(preview.classList.contains("marketplace-photo-default")).toBe(false)
    expect(screen.getByRole("button", { name: strings.marketplace.form.removePhoto })).toBeTruthy()
  })

  it("the other bots keep their glyph: no logo", () => {
    for (const bot of ["rss", "uptime", "welcome"] as const) {
      render(<BotTile item={item(bot)} onOpen={() => {}} />)
      expect(screen.queryByAltText("GitHub")).toBeNull()
      expect(screen.queryByRole("img")).toBeNull()
      cleanup()
    }
  })
})
