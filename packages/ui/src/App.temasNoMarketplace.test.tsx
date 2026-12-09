import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { shellBench } from "./testes/shellBench.js"

/**
 * Settings to the Marketplace's Themes tab (1.4.11): the line under the theme
 * card opens the Marketplace on Themes, where Aurora is.
 */

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe("from Settings to the themes of the Marketplace", () => {
  it('"More themes in the Marketplace" opens the Marketplace on Themes, with Aurora', async () => {
    const { bridge } = shellBench({ channels: ["!lagar:casa.pt"], history: async () => [] })
    render(<App bridge={bridge} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    const user = userEvent.setup()
    await user.click(screen.getAllByRole("button", { name: strings.rail.settings })[0] as HTMLElement)
    await user.click(await screen.findByRole("button", { name: strings.settings.maisTemas }))
    expect(screen.getByRole("heading", { level: 1, name: strings.marketplace.title })).toBeTruthy()
    expect(screen.getByRole("tab", { name: strings.marketplace.sections.themes }).getAttribute("aria-selected")).toBe("true")
    expect(document.querySelector('.marketplace-tile[data-theme-item="aurora"]')).not.toBeNull()
  })
})
