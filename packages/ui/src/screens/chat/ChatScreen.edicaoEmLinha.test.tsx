import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import type { StoredChatMessage } from "@enclave/client-core"
import { strings } from "../../strings.js"
import { MENSAGEM_MAX_CARACTERES } from "./Composer.js"
import { abrirConversa, caixaDaConversa as caixa, ANA, EU, LAGAR } from "../../testes/conversaDeTeste.js"

/**
 * Editing a message in its place, at parity with Discord (26/12/2026).
 *
 * The box opens in the line, with the exact text (paragraphs and markdown);
 * Enter saves, Shift+Enter starts a new line, Esc cancels; the hint under the
 * box says so; the same text sends nothing; an empty text asks to delete.
 */

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const QUANDO = 1_700_000_000_000
const PARAGRAFOS = "**Ordem do dia**\n\nprimeiro ponto\nsegundo ponto"

const HISTORICO = [
  { seq: 1, sender: EU, at: QUANDO, payload: { t: "message", id: "m1", sentAt: QUANDO, body: "primeira minha" } },
  { seq: 2, sender: EU, at: QUANDO + 1000, payload: { t: "message", id: "m2", sentAt: QUANDO + 1000, body: PARAGRAFOS } },
  { seq: 3, sender: ANA, at: QUANDO + 2000, payload: { t: "message", id: "m3", sentAt: QUANDO + 2000, body: "da Ana" } },
] as unknown as StoredChatMessage[]

const linha = (id: string): HTMLElement => document.querySelector<HTMLElement>(`article[data-mensagem="${id}"]`)!
const campo = (): HTMLTextAreaElement => screen.getByLabelText(strings.chat.messageEditLabel) as HTMLTextAreaElement

async function abrir(extra: Record<string, unknown> = {}): Promise<{ editar: ReturnType<typeof vi.fn> }> {
  const editar = vi.fn(async () => ({ ok: true }))
  await abrirConversa({ editMessage: editar, extra: { channels: { history: async () => HISTORICO, ...extra } } })
  return { editar }
}

/** Arrow up in the empty box: the edit opens on the newest own message, m2. */
async function editarUltima(): Promise<HTMLTextAreaElement> {
  caixa().focus()
  fireEvent.keyDown(caixa(), { key: "ArrowUp" })
  return (await screen.findByLabelText(strings.chat.messageEditLabel)) as HTMLTextAreaElement
}

describe("ChatScreen: inline message edit", { timeout: 60_000 }, () => {
  it("opens in the line, not in a dialog, with the exact text and its paragraphs", async () => {
    await abrir()
    const caixaDeEdicao = await editarUltima()
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(caixaDeEdicao.tagName).toBe("TEXTAREA")
    expect(linha("m2").contains(caixaDeEdicao)).toBe(true)
    expect(caixaDeEdicao.value).toBe(PARAGRAFOS)
    // The text of the line gives way to the box: it is not drawn twice.
    expect(linha("m2").querySelector(".message-body > p")).toBeNull()
    expect(document.activeElement).toBe(caixaDeEdicao)
  })

  it("the hint under the box, like Discord", async () => {
    await abrir()
    await editarUltima()
    const dica = linha("m2").querySelector(".message-edicao-dica") as HTMLElement
    expect(dica.textContent).toBe(
      `${strings.chat.messageEditHintEsc} ${strings.chat.messageEditCancel} · ${strings.chat.messageEditHintEnter} ${strings.chat.messageEditSaveVerb}`,
    )
  })

  it("Enter saves the text with its paragraphs", async () => {
    const { editar } = await abrir()
    await editarUltima()
    const novo = `${PARAGRAFOS}\n\nterceiro parágrafo`
    fireEvent.change(campo(), { target: { value: novo } })
    fireEvent.keyDown(campo(), { key: "Enter" })
    expect(editar).toHaveBeenCalledWith(LAGAR, "m2", novo)
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
  })

  it("Shift+Enter does not save: the key is left to make a new line", async () => {
    const { editar } = await abrir()
    await editarUltima()
    fireEvent.change(campo(), { target: { value: "outro" } })
    expect(fireEvent.keyDown(campo(), { key: "Enter", shiftKey: true })).toBe(true)
    expect(editar).not.toHaveBeenCalled()
    expect(campo()).toBeTruthy()
  })

  it("Esc cancels, sends nothing, and gives the focus back to the input bar", async () => {
    const { editar } = await abrir()
    await editarUltima()
    fireEvent.change(campo(), { target: { value: "não era isto" } })
    fireEvent.keyDown(campo(), { key: "Escape" })
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
    expect(editar).not.toHaveBeenCalled()
    expect(within(linha("m2")).getByText("primeiro ponto", { exact: false })).toBeTruthy()
    await vi.waitFor(() => expect(document.activeElement).toBe(caixa()))
  })

  it("the cancel and save words under the box work with a click", async () => {
    const { editar } = await abrir()
    await editarUltima()
    fireEvent.change(campo(), { target: { value: "corrigida" } })
    fireEvent.click(within(linha("m2")).getByRole("button", { name: strings.chat.messageEditSaveVerb }))
    expect(editar).toHaveBeenCalledWith(LAGAR, "m2", "corrigida")

    await editarUltima()
    fireEvent.click(within(linha("m2")).getByRole("button", { name: strings.chat.messageEditCancel }))
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
    expect(editar).toHaveBeenCalledTimes(1)
  })

  it("saving the same text closes the box and sends nothing", async () => {
    const { editar } = await abrir()
    await editarUltima()
    fireEvent.keyDown(campo(), { key: "Enter" })
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
    expect(editar).not.toHaveBeenCalled()
  })

  it("saving an empty text asks to delete the message; no keeps the box open", async () => {
    const apagar = vi.fn(async () => ({ ok: true }))
    const { editar } = await abrir({ deleteMessage: apagar })
    await editarUltima()
    fireEvent.change(campo(), { target: { value: "  \n " } })
    fireEvent.keyDown(campo(), { key: "Enter" })
    const pergunta = await screen.findByRole("alertdialog")
    expect(within(pergunta).getByText(strings.chat.messageDeleteConfirm)).toBeTruthy()
    fireEvent.click(within(pergunta).getByRole("button", { name: strings.confirmar.cancelar }))
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(campo()).toBeTruthy()
    expect(apagar).not.toHaveBeenCalled()

    fireEvent.keyDown(campo(), { key: "Enter" })
    const outra = await screen.findByRole("alertdialog")
    await act(async () => {
      fireEvent.click(within(outra).getByRole("button", { name: strings.chat.messageDelete }))
    })
    await vi.waitFor(() => expect(apagar).toHaveBeenCalledWith(LAGAR, "m2"))
    await vi.waitFor(() => expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull())
    expect(editar).not.toHaveBeenCalled()
  })

  it("over the limit, saving says so and keeps the box and the text, with the counter of the input bar (C-4)", async () => {
    const { editar } = await abrir()
    await editarUltima()
    const longo = "a".repeat(MENSAGEM_MAX_CARACTERES + 3)
    fireEvent.change(campo(), { target: { value: longo } })
    expect(linha("m2").querySelector(".composer-contador.passou")?.textContent).toBe("-3")
    fireEvent.keyDown(campo(), { key: "Enter" })
    expect(editar).not.toHaveBeenCalled()
    expect(campo().value).toBe(longo)
    expect(within(linha("m2")).getByRole("alert").textContent).toBe(strings.chat.messageTooLong(MENSAGEM_MAX_CARACTERES))
    fireEvent.change(campo(), { target: { value: longo.slice(3) } })
    expect(within(linha("m2")).queryByRole("alert")).toBeNull()
    fireEvent.keyDown(campo(), { key: "Enter" })
    expect(editar).toHaveBeenCalledWith(LAGAR, "m2", longo.slice(3))
  })

  it("a refused edit comes back in its box, with the text (C-4)", async () => {
    const { editar } = await abrir()
    editar.mockRejectedValueOnce(new Error("refused"))
    await editarUltima()
    fireEvent.change(campo(), { target: { value: "o texto novo" } })
    fireEvent.keyDown(campo(), { key: "Enter" })
    await vi.waitFor(() => expect(campo().value).toBe("o texto novo"))
    fireEvent.keyDown(campo(), { key: "Enter" })
    await vi.waitFor(() => expect(editar).toHaveBeenCalledTimes(2))
    expect(editar).toHaveBeenLastCalledWith(LAGAR, "m2", "o texto novo")
  })

  it("refused late, while the person writes a new message: the box does not take the focus, and the text waits in that edit (C-4)", async () => {
    const { editar } = await abrir()
    let refuse!: (error: Error) => void
    editar.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)))
    await editarUltima()
    fireEvent.change(campo(), { target: { value: "o texto novo" } })
    fireEvent.keyDown(campo(), { key: "Enter" })
    fireEvent.change(caixa(), { target: { value: "outra coisa" } })
    await act(async () => refuse(new Error("refused")))
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
    fireEvent.change(caixa(), { target: { value: "" } })
    expect((await editarUltima()).value).toBe("o texto novo")
    // Cancel lets it go: the next edit starts from the message.
    fireEvent.keyDown(campo(), { key: "Escape" })
    expect((await editarUltima()).value).toBe(PARAGRAFOS)
  })

  it("the message menu opens the same box in the line", async () => {
    await abrir()
    fireEvent.contextMenu(linha("m1"))
    fireEvent.click(await screen.findByRole("menuitem", { name: strings.chat.messageEdit }))
    const caixaDeEdicao = await screen.findByLabelText(strings.chat.messageEditLabel)
    expect(linha("m1").contains(caixaDeEdicao)).toBe(true)
    expect((caixaDeEdicao as HTMLTextAreaElement).value).toBe("primeira minha")
  })

  it("from the message menu opened with the focus in the input bar, the focus stays in the edit box (C-2)", async () => {
    await abrir()
    caixa().focus()
    // A long press opens the menu and takes no focus: the input bar still has it.
    fireEvent.contextMenu(linha("m1"))
    const item = await screen.findByRole("menuitem", { name: strings.chat.messageEdit })
    await act(async () => {
      fireEvent.click(item)
    })
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull())
    expect(document.activeElement).toBe(campo())
  })

  it("Esc on the message menu still gives the focus back to the input bar", async () => {
    await abrir()
    caixa().focus()
    fireEvent.contextMenu(linha("m1"))
    await screen.findByRole("menuitem", { name: strings.chat.messageEdit })
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" })
    })
    await vi.waitFor(() => expect(document.activeElement).toBe(caixa()))
  })
})
