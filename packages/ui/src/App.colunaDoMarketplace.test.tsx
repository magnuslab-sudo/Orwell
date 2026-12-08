import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { shellBench } from "./testes/shellBench.js"

/**
 * The Marketplace is its own page (12/2026).
 *
 * Report from production, on a computer: the Marketplace drew the channel column
 * on its left, titled "Settings", with only "Add friends" in it. The column is
 * drawn for every destination but Friends, and it has no branch for the
 * Marketplace, so it fell into the last one. The Marketplace has its own
 * horizontal menu: no column, and the page takes the width (`.app.sem-barra`).
 *
 * The other destinations keep the column: Me (post, edit profile), Settings
 * (the sections) and Feed (add friends) each have their own branch of it.
 */

afterEach(cleanup)

const LAGAR = "!lagar:casa.pt"

async function abrir(): Promise<ReturnType<typeof userEvent.setup>> {
  const { bridge } = shellBench({ channels: [LAGAR], history: async () => [] })
  render(<App bridge={bridge} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  return userEvent.setup()
}

describe("a coluna dos canais e o Marketplace", () => {
  it("o Marketplace não desenha a coluna dos canais, e ocupa a largura", async () => {
    const user = await abrir()
    await user.click(screen.getByRole("button", { name: strings.rail.marketplace }))
    expect(document.querySelector(".marketplace")).not.toBeNull()
    expect(document.querySelector("aside.sidebar")).toBeNull()
    expect(screen.queryByRole("button", { name: strings.sidebar.addFriend })).toBeNull()
    expect(document.querySelector(".app")?.classList.contains("sem-barra")).toBe(true)
  })

  it("as Comunidades, o Eu, as Definições e o Feed continuam com a sua coluna", async () => {
    const user = await abrir()
    for (const [destino, titulo] of [
      [strings.rail.chat, strings.sidebar.headerChat],
      [strings.rail.profile, strings.sidebar.headerProfile],
      [strings.rail.settings, strings.sidebar.headerSettings],
      [strings.rail.social, strings.sidebar.headerSocial],
    ] as const) {
      await user.click(screen.getAllByRole("button", { name: destino })[0] as HTMLElement)
      const coluna = document.querySelector("aside.sidebar")
      expect(coluna, destino).not.toBeNull()
      expect(coluna?.querySelector(".sidebar-titulo")?.textContent, destino).toBe(titulo)
      expect(document.querySelector(".app")?.classList.contains("sem-barra"), destino).toBe(false)
    }
  })
})
