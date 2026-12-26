import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { strings } from "../../strings.js"
import { EditarMensagem } from "./EditarMensagem.js"

/**
 * Editing a message kept its words and lost its paragraphs (26/12/2026).
 *
 * The cause: the edit field was an `<input>`. The HTML value sanitisation of a
 * single-line input strips every line break, so the field showed the text in
 * one line, and saving sent that one line. The core and the fold keep "\n"
 * (see `dobras.ts`), and the line draws it like a new message does.
 */
afterEach(cleanup)

const PARAGRAFOS = "primeiro parágrafo\n\nsegundo parágrafo\nlinha seguinte"

describe("EditarMensagem keeps the paragraphs", () => {
  it("the field opens with the exact text, line breaks included", () => {
    render(<EditarMensagem texto={PARAGRAFOS} onGuardar={vi.fn()} onClose={vi.fn()} />)
    const campo = screen.getByLabelText(strings.chat.messageEditLabel) as HTMLTextAreaElement
    expect(campo.value).toBe(PARAGRAFOS)
  })

  it("saving sends the line breaks", () => {
    const guardar = vi.fn()
    render(<EditarMensagem texto="antes" onGuardar={guardar} onClose={vi.fn()} />)
    const campo = screen.getByLabelText(strings.chat.messageEditLabel) as HTMLTextAreaElement
    fireEvent.change(campo, { target: { value: PARAGRAFOS } })
    fireEvent.submit(campo.closest("form") as HTMLFormElement)
    expect(guardar).toHaveBeenCalledWith(PARAGRAFOS)
  })
})
