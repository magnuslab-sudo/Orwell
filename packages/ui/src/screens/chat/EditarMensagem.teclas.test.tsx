import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { strings } from "../../strings.js"
import { EditarMensagem } from "./EditarMensagem.js"

/**
 * The keys of the edit box (26/12/2026), like Discord: Enter saves, Shift+Enter
 * starts a new line, Esc cancels. With a finger, Enter starts a new line, like
 * in the input bar, and the words under the box save and cancel.
 */
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const campo = (): HTMLTextAreaElement => screen.getByLabelText(strings.chat.messageEditLabel) as HTMLTextAreaElement

function comDedo(): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(hover: none) and (pointer: coarse)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

describe("EditarMensagem: keys", () => {
  it("Enter saves, Shift+Enter does not, Esc cancels", () => {
    const guardar = vi.fn()
    const fechar = vi.fn()
    render(<EditarMensagem texto="um" onGuardar={guardar} onClose={fechar} />)
    fireEvent.change(campo(), { target: { value: "um\ndois" } })
    expect(fireEvent.keyDown(campo(), { key: "Enter", shiftKey: true })).toBe(true)
    expect(guardar).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(campo(), { key: "Enter" })).toBe(false)
    expect(guardar).toHaveBeenCalledWith("um\ndois")
    fireEvent.keyDown(campo(), { key: "Escape" })
    expect(fechar).toHaveBeenCalledTimes(1)
  })

  it("Enter in an IME composition picks the characters, it does not save", () => {
    const guardar = vi.fn()
    render(<EditarMensagem texto="um" onGuardar={guardar} onClose={vi.fn()} />)
    fireEvent.keyDown(campo(), { key: "Enter", keyCode: 229 })
    expect(guardar).not.toHaveBeenCalled()
  })

  it("Esc does not reach the conversation behind the box", () => {
    const atras = vi.fn()
    render(
      <div onKeyDown={atras}>
        <EditarMensagem texto="um" onGuardar={vi.fn()} onClose={vi.fn()} />
      </div>,
    )
    fireEvent.keyDown(campo(), { key: "Escape" })
    expect(atras).not.toHaveBeenCalled()
  })

  it("with a finger, Enter starts a new line; the words under the box save and cancel", () => {
    comDedo()
    const guardar = vi.fn()
    const fechar = vi.fn()
    render(<EditarMensagem texto="um" onGuardar={guardar} onClose={fechar} />)
    expect(fireEvent.keyDown(campo(), { key: "Enter" })).toBe(true)
    expect(guardar).not.toHaveBeenCalled()
    // No keys to name on a phone: only the two words.
    expect(document.querySelector(".message-edicao-dica")?.textContent).toBe(
      `${strings.chat.messageEditCancel} · ${strings.chat.messageEditSaveVerb}`,
    )
    fireEvent.click(screen.getByRole("button", { name: strings.chat.messageEditSaveVerb }))
    expect(guardar).toHaveBeenCalledWith("um")
    fireEvent.click(screen.getByRole("button", { name: strings.chat.messageEditCancel }))
    expect(fechar).toHaveBeenCalledTimes(1)
  })

  it("the box opens focused, with the cursor at the end", () => {
    render(<EditarMensagem texto={"um\n\ndois"} onGuardar={vi.fn()} onClose={vi.fn()} />)
    expect(document.activeElement).toBe(campo())
    expect(campo().selectionStart).toBe("um\n\ndois".length)
  })
})
