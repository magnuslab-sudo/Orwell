import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, screen } from "@testing-library/react"
import { strings } from "../../strings.js"
import { abrirConversa, caixaDaConversa as caixa, LAGAR } from "../../testes/conversaDeTeste.js"

/**
 * Arrow up in the empty box opens the edit of the last own message
 * (P4.1, 1.4.16), in its line since 26/12/2026. The same box as the message
 * menu; closing it gives the focus back to the input bar.
 */

afterEach(cleanup)
beforeEach(() => localStorage.clear())

describe("ChatScreen: arrow up edits the last own message", { timeout: 60_000 }, () => {
  it("opens the edit with the text of the last own message", async () => {
    const editar = vi.fn(async () => ({ ok: true }))
    await abrirConversa({ editMessage: editar })
    caixa().focus()
    fireEvent.keyDown(caixa(), { key: "ArrowUp" })
    const campo = (await screen.findByLabelText(strings.chat.messageEditLabel)) as HTMLTextAreaElement
    expect(campo.value).toBe("a minha última")
    fireEvent.change(campo, { target: { value: "a minha última, corrigida" } })
    fireEvent.click(screen.getByRole("button", { name: strings.chat.messageEditSaveVerb }))
    expect(editar).toHaveBeenCalledWith(LAGAR, "m2", "a minha última, corrigida")
  })

  it("closing it gives the focus back to the box", async () => {
    await abrirConversa({ editMessage: vi.fn(async () => ({ ok: true })) })
    caixa().focus()
    fireEvent.keyDown(caixa(), { key: "ArrowUp" })
    await screen.findByLabelText(strings.chat.messageEditLabel)
    fireEvent.click(screen.getByRole("button", { name: strings.chat.messageEditCancel }))
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
    await vi.waitFor(() => expect(document.activeElement).toBe(caixa()))
  })

  it("a host that cannot edit does nothing", async () => {
    await abrirConversa()
    caixa().focus()
    expect(fireEvent.keyDown(caixa(), { key: "ArrowUp" })).toBe(true)
    expect(screen.queryByLabelText(strings.chat.messageEditLabel)).toBeNull()
  })
})
