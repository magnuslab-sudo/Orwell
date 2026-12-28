import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ExploreBridge, ExploreListing } from "../../bridge.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { Explorar } from "./Explorar.js"

afterEach(cleanup)

const listing = (canal: string, nome: string): ExploreListing => ({ canal, nome, descricao: "", membros: 10, novos7d: 0, publicadoEm: 1, autor: "@a:x", anuncio: {}, segredo: "s", linkId: "l" })
const A = listing("!a:x", "Alfa")
const B = listing("!b:x", "Beta")

async function open(extra: Partial<ExploreBridge> = {}): Promise<void> {
  const explore = { index: async () => ({ listings: [A, B], rejected: 0 }), join: vi.fn(), report: vi.fn(async () => ({ ok: true })), ...extra } as unknown as ExploreBridge
  await act(async () => {
    render(
      <ConfirmarProvider>
        <Explorar explore={explore} isMember={() => false} onOpen={vi.fn()} />
      </ConfirmarProvider>,
    )
  })
}
const card = (name: string): HTMLElement => screen.getByRole("button", { name: new RegExp(name) })
const sheet = (name: string): HTMLElement => screen.getByRole("dialog", { name })

/** The report belongs to the community it was written about (L-3); the sheet is a real dialog (L-12). */
describe("Explore: the sheet of one community", () => {
  it("L-3: the receipt of a report about one is not on the sheet of the next", async () => {
    const report = vi.fn(async () => ({ ok: true }))
    await open({ report })
    fireEvent.click(card("Alfa"))
    fireEvent.click(within(sheet("Alfa")).getByRole("button", { name: strings.explore.report }))
    fireEvent.click(screen.getByRole("checkbox"))
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: strings.denunciar.enviar })))
    expect(screen.getByText(strings.denunciar.enviada)).toBeTruthy()

    // Straight from one card to the other, with the first sheet still open.
    fireEvent.click(card("Beta"))
    expect(within(sheet("Beta")).queryByText(strings.denunciar.enviada)).toBeNull()
    fireEvent.click(within(sheet("Beta")).getByRole("button", { name: strings.explore.report }))
    fireEvent.click(screen.getByRole("checkbox"))
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: strings.denunciar.enviar })))
    expect(report.mock.calls.map((call) => (call as unknown as [ExploreListing])[0].canal)).toEqual(["!a:x", "!b:x"])
  })

  it("L-3: a note half written, a reason and the good-faith box stay with their community", async () => {
    await open()
    fireEvent.click(card("Alfa"))
    fireEvent.click(within(sheet("Alfa")).getByRole("button", { name: strings.explore.report }))
    fireEvent.change(screen.getByRole("textbox", { name: strings.denunciar.nota }), { target: { value: "é sobre a Alfa" } })
    fireEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(card("Beta"))
    expect(screen.queryByRole("textbox", { name: strings.denunciar.nota })).toBeNull()
    fireEvent.click(within(sheet("Beta")).getByRole("button", { name: strings.explore.report }))
    expect((screen.getByRole("textbox", { name: strings.denunciar.nota }) as HTMLTextAreaElement).value).toBe("")
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false)
  })

  it("L-3: the error of joining one is not on the next", async () => {
    await open({ join: vi.fn().mockRejectedValue(new Error("boom")) })
    fireEvent.click(card("Alfa"))
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: strings.explore.join })))
    expect(screen.getByRole("alert")).toBeTruthy()
    fireEvent.click(card("Beta"))
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("L-12: focus goes in, Esc closes, and focus goes back to the card", async () => {
    await open()
    card("Alfa").focus()
    fireEvent.click(card("Alfa"))
    expect(sheet("Alfa").getAttribute("aria-modal")).toBe("true")
    expect(sheet("Alfa").contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(card("Alfa"))
  })

  it("L-12: with a note written, Esc and Close ask first", async () => {
    await open()
    fireEvent.click(card("Alfa"))
    fireEvent.click(screen.getByRole("button", { name: strings.explore.report }))
    fireEvent.change(screen.getByRole("textbox", { name: strings.denunciar.nota }), { target: { value: "nota" } })
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    let question = await screen.findByRole("alertdialog", { name: strings.confirmar.discardWritten })
    fireEvent.click(within(question).getByRole("button", { name: strings.confirmar.cancelar }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect((screen.getByRole("textbox", { name: strings.denunciar.nota }) as HTMLTextAreaElement).value).toBe("nota")
    fireEvent.click(screen.getByRole("button", { name: strings.explore.close }))
    question = await screen.findByRole("alertdialog")
    fireEvent.click(within(question).getByRole("button", { name: strings.confirmar.descartar }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
})
