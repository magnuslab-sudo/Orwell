import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { strings } from "../../strings.js"
import { SeccaoBanimentos, type BanListado } from "./SeccaoBanimentos.js"

afterEach(cleanup)

const nomes: Record<string, string> = { "@bruno:s": "Bruno", "@carla:s": "Carla", "@ana:s": "Ana" }
const nomeDe = (endereco: string): string => nomes[endereco] ?? endereco

describe("the Bans tab (1.4.0)", () => {
  it("lists who, when and by whom, and lifts a ban", async () => {
    let lista: BanListado[] = [
      { address: "@bruno:s", at: Date.UTC(2026, 11, 1), by: "@ana:s" },
      { address: "@carla:s", at: Date.UTC(2026, 10, 30), by: "@ana:s" },
    ]
    const levantar = vi.fn(async (quem: string) => {
      lista = lista.filter((ban) => ban.address !== quem)
    })
    render(<SeccaoBanimentos carregar={() => lista} nomeDe={nomeDe} levantar={levantar} />)
    expect(screen.getByText("Bruno")).toBeTruthy()
    expect(screen.getByText("Carla")).toBeTruthy()
    expect(screen.getAllByText((texto) => texto.includes("Ana")).length).toBe(2)
    const botoes = screen.getAllByRole("button", { name: strings.roomProperties.banimentos.levantar })
    await userEvent.click(botoes[0] as HTMLElement)
    expect(levantar).toHaveBeenCalledWith("@bruno:s")
    expect(screen.queryByText("Bruno")).toBeNull()
    expect(screen.getByText("Carla")).toBeTruthy()
  })

  it("says so when nobody is banned", () => {
    render(<SeccaoBanimentos carregar={() => []} nomeDe={nomeDe} levantar={async () => {}} />)
    expect(screen.getByText(strings.roomProperties.banimentos.vazia)).toBeTruthy()
  })

  it("a refused lift stays on the line, with the reason", async () => {
    const levantar = vi.fn(async () => {
      throw new Error("you may not ban this person here")
    })
    render(<SeccaoBanimentos carregar={() => [{ address: "@bruno:s", at: 1, by: "@ana:s" }]} nomeDe={nomeDe} levantar={levantar} />)
    await userEvent.click(screen.getByRole("button", { name: strings.roomProperties.banimentos.levantar }))
    expect(screen.getByText("Bruno")).toBeTruthy()
    expect(document.body.textContent).toContain("835")
  })
})
