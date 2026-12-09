import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { readPrefs } from "../../hooks/usePrefs.js"
import { strings } from "../../strings.js"
import { Marketplace } from "./Marketplace.js"
import { MARKETPLACE_SECTIONS, itemsOf } from "./catalogue.js"

/**
 * Themes live in the Marketplace (1.4.11). Aurora is the first
 * theme: a colour tile like the bot tiles, with Apply and Remove. Settings keeps
 * Dark, Light and System. Whoever is on Aurora keeps it, with nothing to do.
 */

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})
afterEach(cleanup)

function abrirTemas(): HTMLElement {
  render(<Marketplace communities={[]} />)
  fireEvent.click(screen.getByRole("tab", { name: strings.marketplace.sections.themes }))
  return screen.getByRole("tabpanel")
}

describe("the Themes tab of the Marketplace", () => {
  it("is live, and its first item is Aurora", () => {
    expect(MARKETPLACE_SECTIONS.find((s) => s.id === "themes")?.status).toBe("live")
    expect(itemsOf("themes").map((i) => i.id)).toEqual(["theme:aurora"])
  })

  it("shows Aurora as a colour tile with its line and Apply; no Coming soon", () => {
    const painel = abrirTemas()
    expect(within(painel).queryByRole("heading", { name: strings.marketplace.comingSoon })).toBeNull()
    const tile = painel.querySelector<HTMLElement>('.marketplace-tile[data-theme-item="aurora"]')
    expect(tile).not.toBeNull()
    expect(tile!.style.getPropertyValue("--tile-from")).not.toBe("")
    expect(tile!.style.getPropertyValue("--tile-to")).not.toBe("")
    expect(within(tile!).getByText(strings.marketplace.themes.aurora.name)).toBeTruthy()
    expect(within(tile!).getByText(strings.marketplace.themes.aurora.what)).toBeTruthy()
    expect(within(tile!).getByRole("button", { name: `${strings.marketplace.themes.apply} ${strings.marketplace.themes.aurora.name}` })).toBeTruthy()
  })

  it("Apply puts Aurora on this device at once; Remove goes back to Dark", () => {
    const painel = abrirTemas()
    const tile = painel.querySelector<HTMLElement>('.marketplace-tile[data-theme-item="aurora"]')!
    fireEvent.click(within(tile).getByRole("button", { name: `${strings.marketplace.themes.apply} ${strings.marketplace.themes.aurora.name}` }))
    expect(readPrefs().tema).toBe("aurora")
    expect(document.documentElement.dataset.theme).toBe("aurora")
    expect(within(tile).getByText(strings.marketplace.themes.inUse)).toBeTruthy()
    fireEvent.click(within(tile).getByRole("button", { name: `${strings.marketplace.themes.remove} ${strings.marketplace.themes.aurora.name}` }))
    expect(readPrefs().tema).toBe("escuro")
    expect(document.documentElement.dataset.theme).toBe("escuro")
    expect(within(tile).queryByText(strings.marketplace.themes.inUse)).toBeNull()
  })

  it("someone already on Aurora sees it in use, with Remove, and nothing changes by opening the tab", () => {
    const painel = abrirTemas()
    fireEvent.click(within(painel).getByRole("button", { name: `${strings.marketplace.themes.apply} ${strings.marketplace.themes.aurora.name}` }))
    cleanup()
    const outra = abrirTemas()
    expect(readPrefs().tema).toBe("aurora")
    expect(within(outra).getByText(strings.marketplace.themes.inUse)).toBeTruthy()
    expect(within(outra).getByRole("button", { name: `${strings.marketplace.themes.remove} ${strings.marketplace.themes.aurora.name}` })).toBeTruthy()
  })

  it("opens on Themes when asked (the Settings line)", () => {
    render(<Marketplace communities={[]} initialSection="themes" />)
    expect(screen.getByRole("tab", { name: strings.marketplace.sections.themes }).getAttribute("aria-selected")).toBe("true")
    expect(document.querySelector('.marketplace-tile[data-theme-item="aurora"]')).not.toBeNull()
  })
})
