import { afterEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { RichDoc } from "@enclave/protocol"
import { strings } from "../../strings.js"
import { docDeTexto, textoSimples, vazio } from "../../lib/editorRico/modelo.js"
import { EditorRico } from "./EditorRico.js"

afterEach(cleanup)

let ultimo: RichDoc = vazio()

function Harness({ inicial, onKeyDown }: { inicial?: RichDoc; onKeyDown?: (e: React.KeyboardEvent) => void }): React.JSX.Element {
  const [doc, setDoc] = useState<RichDoc>(inicial ?? vazio())
  ultimo = doc
  return (
    <EditorRico
      doc={doc}
      onDoc={(novo) => {
        ultimo = novo
        setDoc(novo)
      }}
      rotulo="Write a post"
      onKeyDown={onKeyDown}
    />
  )
}

const caixa = (): HTMLElement => screen.getByRole("textbox", { name: "Write a post" })

/** Put the DOM selection at a model position (block, offset), the way a click would. */
function seleccionar(b1: number, o1: number, b2 = b1, o2 = o1): void {
  const pos = (b: number, o: number): [Node, number] => {
    const bloco = caixa().querySelector(`[data-bloco="${b}"]`) as HTMLElement
    const andar = document.createTreeWalker(bloco, NodeFilter.SHOW_TEXT)
    let resto = o
    let no = andar.nextNode()
    while (no) {
      const n = (no.textContent ?? "").length
      if (resto <= n) return [no, resto]
      resto -= n
      no = andar.nextNode()
    }
    return [bloco, 0]
  }
  const [a, ao] = pos(b1, o1)
  const [f, fo] = pos(b2, o2)
  const sel = document.getSelection() as Selection
  sel.setBaseAndExtent(a, ao, f, fo)
  fireEvent(document, new Event("selectionchange"))
}

function escrever(texto: string): void {
  for (const letra of texto) {
    fireEvent(caixa(), new InputEvent("beforeinput", { inputType: "insertText", data: letra, bubbles: true, cancelable: true }))
  }
}

describe("EditorRico: a model-first editor, no HTML in or out", () => {
  it("is a labelled multi-line text box that says it is empty", () => {
    render(<Harness />)
    expect(caixa().getAttribute("aria-multiline")).toBe("true")
    expect(caixa().getAttribute("contenteditable")).toBe("true")
    expect(caixa().hasAttribute("data-vazio")).toBe(true)
  })

  it("typing goes into the model, and the DOM is drawn from it", () => {
    render(<Harness />)
    caixa().focus()
    seleccionar(0, 0)
    escrever("Olá")
    expect(textoSimples(ultimo)).toBe("Olá")
    expect(caixa().textContent).toBe("Olá")
    expect(caixa().hasAttribute("data-vazio")).toBe(false)
  })

  it("Enter splits the block", () => {
    render(<Harness inicial={docDeTexto("abcd")} />)
    seleccionar(0, 2)
    fireEvent(caixa(), new InputEvent("beforeinput", { inputType: "insertParagraph", bubbles: true, cancelable: true }))
    expect(ultimo.blocks.length).toBe(2)
  })

  it("Bold over a selection marks it; the button says it is on", () => {
    render(<Harness inicial={docDeTexto("abcd")} />)
    seleccionar(0, 0, 0, 2)
    const negrito = screen.getByRole("button", { name: strings.feed.editor.negrito })
    fireEvent.mouseDown(negrito)
    fireEvent.click(negrito)
    expect(ultimo.blocks[0]?.runs[0]).toEqual({ t: "ab", m: ["b"] })
    seleccionar(0, 0, 0, 2)
    expect(negrito.getAttribute("aria-pressed")).toBe("true")
    expect(caixa().querySelector("strong, .er-b")).not.toBeNull()
  })

  it("Bold at the caret applies to what is typed next", () => {
    render(<Harness inicial={docDeTexto("a")} />)
    seleccionar(0, 1)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.negrito }))
    escrever("b")
    expect(ultimo.blocks[0]?.runs).toEqual([{ t: "a" }, { t: "b", m: ["b"] }])
  })

  it("italic, underline and strikethrough each have a button", () => {
    render(<Harness inicial={docDeTexto("abc")} />)
    for (const [nome, marca] of [
      [strings.feed.editor.italico, "i"],
      [strings.feed.editor.sublinhado, "u"],
      [strings.feed.editor.rasurado, "s"],
    ] as const) {
      seleccionar(0, 0, 0, 3)
      fireEvent.click(screen.getByRole("button", { name: nome }))
      expect(ultimo.blocks[0]?.runs[0]?.m).toContain(marca)
    }
  })

  it("the keyboard shortcuts toggle marks; Ctrl+Enter goes to the host", () => {
    const onKeyDown = vi.fn()
    render(<Harness inicial={docDeTexto("abc")} onKeyDown={onKeyDown} />)
    seleccionar(0, 0, 0, 3)
    fireEvent.keyDown(caixa(), { key: "b", ctrlKey: true })
    expect(ultimo.blocks[0]?.runs[0]?.m).toEqual(["b"])
    seleccionar(0, 0, 0, 3)
    fireEvent.keyDown(caixa(), { key: "u", ctrlKey: true })
    expect(ultimo.blocks[0]?.runs[0]?.m).toEqual(["b", "u"])
    fireEvent.keyDown(caixa(), { key: "Enter", ctrlKey: true })
    expect(onKeyDown).toHaveBeenCalled()
  })

  it("size, lists and quote change the block kind", () => {
    render(<Harness inicial={docDeTexto("abc")} />)
    seleccionar(0, 1)
    fireEvent.change(screen.getByRole("combobox", { name: strings.feed.editor.tamanho }), { target: { value: "title" } })
    expect(ultimo.blocks[0]?.k).toBe("title")
    seleccionar(0, 1)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.listaComMarcas }))
    expect(ultimo.blocks[0]?.k).toBe("ul")
    seleccionar(0, 1)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.listaNumerada }))
    expect(ultimo.blocks[0]?.k).toBe("ol")
    seleccionar(0, 1)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.citacao }))
    expect(ultimo.blocks[0]?.k).toBe("quote")
  })

  it("the palette is a list of twelve named colours plus Default; the chosen one has a check mark", () => {
    render(<Harness inicial={docDeTexto("abc")} />)
    seleccionar(0, 0, 0, 2)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.cor }))
    const paleta = screen.getByRole("listbox", { name: strings.feed.editor.cor })
    const opcoes = within(paleta).getAllByRole("option")
    expect(opcoes.length).toBe(13)
    expect(opcoes[0]?.textContent).toContain(strings.feed.editor.corPorOmissao)
    fireEvent.click(within(paleta).getByRole("option", { name: strings.feed.editor.cores.teal }))
    expect(ultimo.blocks[0]?.runs[0]).toEqual({ t: "ab", c: "teal" })
    seleccionar(0, 0, 0, 2)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.cor }))
    const escolhida = screen.getByRole("option", { name: strings.feed.editor.cores.teal })
    expect(escolhida.getAttribute("aria-selected")).toBe("true")
    expect(escolhida.querySelector("[data-visto]")).not.toBeNull()
    fireEvent.click(screen.getByRole("option", { name: strings.feed.editor.corPorOmissao }))
    expect(ultimo.blocks[0]?.runs[0]).toEqual({ t: "abc" })
  })

  it("a link takes only http(s); anything else is refused with a sentence", () => {
    render(<Harness inicial={docDeTexto("site")} />)
    seleccionar(0, 0, 0, 4)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.ligacao }))
    const endereco = screen.getByRole("textbox", { name: strings.feed.editor.enderecoDaLigacao })
    fireEvent.change(endereco, { target: { value: "javascript:alert(1)" } })
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.aplicarLigacao }))
    expect(screen.getByRole("alert").textContent).toBeTruthy()
    expect(ultimo.blocks[0]?.runs[0]?.a).toBeUndefined()
    fireEvent.change(endereco, { target: { value: "https://example.org" } })
    fireEvent.click(screen.getByRole("button", { name: strings.feed.editor.aplicarLigacao }))
    expect(ultimo.blocks[0]?.runs[0]).toEqual({ t: "site", a: "https://example.org" })
  })

  it("pasting HTML inserts its plain text only: no element from the clipboard reaches the editor", () => {
    render(<Harness />)
    seleccionar(0, 0)
    const dados = {
      types: ["text/html", "text/plain"],
      files: [] as File[],
      items: [] as DataTransferItem[],
      getData: (tipo: string) => (tipo === "text/plain" ? "olá mundo" : '<b onclick="x()">olá</b><script>alert(1)</script><img src=x>'),
    }
    fireEvent.paste(caixa(), { clipboardData: dados })
    expect(textoSimples(ultimo)).toBe("olá mundo")
    expect(caixa().querySelector("script, img, b, [onclick]")).toBeNull()
  })

  it("the counter shows the limit, and going over it says so", () => {
    render(<Harness inicial={docDeTexto("x".repeat(4199))} />)
    expect(screen.getByText(strings.feed.editor.contador(4199, 4200))).toBeTruthy()
    seleccionar(0, 4199)
    escrever("yz")
    expect(caixa().getAttribute("aria-invalid")).toBe("true")
    expect(screen.getByText(strings.feed.editor.demasiadoLongo(4200))).toBeTruthy()
  })

  it("after an IME composition the block is read back from the DOM, through the same whitelist", () => {
    render(<Harness inicial={docDeTexto("ab")} />)
    seleccionar(0, 2)
    fireEvent.compositionStart(caixa())
    const texto = caixa().querySelector('[data-bloco="0"]')?.firstChild?.firstChild as Text
    act(() => {
      texto.data = "abかな"
    })
    fireEvent.compositionEnd(caixa(), { data: "かな" })
    expect(textoSimples(ultimo)).toBe("abかな")
  })

  it("a draft comes back with its formatting", () => {
    const doc: RichDoc = {
      v: 1,
      blocks: [
        { k: "title", runs: [{ t: "T" }] },
        { k: "p", runs: [{ t: "azul", c: "blue" }, { t: " e " }, { t: "it", m: ["i"] }] },
      ],
    }
    render(<Harness inicial={doc} />)
    expect(caixa().querySelector(".er-title")?.textContent).toBe("T")
    expect(caixa().querySelector(".tinta-blue")?.textContent).toBe("azul")
    expect(caixa().querySelector(".er-i")?.textContent).toBe("it")
    expect(ultimo).toEqual(doc)
  })

  it("undo and redo walk back and forth through the model", () => {
    render(<Harness />)
    seleccionar(0, 0)
    escrever("ab")
    fireEvent.keyDown(caixa(), { key: "z", ctrlKey: true })
    expect(textoSimples(ultimo)).toBe("a")
    fireEvent.keyDown(caixa(), { key: "z", ctrlKey: true, shiftKey: true })
    expect(textoSimples(ultimo)).toBe("ab")
  })
})
