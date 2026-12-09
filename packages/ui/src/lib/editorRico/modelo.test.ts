import { describe, expect, it } from "vitest"
import { lerRich, type RichDoc } from "@enclave/protocol"
import {
  alternarMarca,
  apagar,
  definirBloco,
  definirCor,
  definirLigacao,
  docDeTexto,
  estadoDaSeleccao,
  inserir,
  normalizar,
  textoSimples,
  vazio,
  type Seleccao,
} from "./modelo.js"

const em = (b: number, o: number): Seleccao => ({ ancora: { b, o }, foco: { b, o } })
const de = (b1: number, o1: number, b2: number, o2: number): Seleccao => ({ ancora: { b: b1, o: o1 }, foco: { b: b2, o: o2 } })

describe("editorRico/modelo: the RichDoc is the only source of truth", () => {
  it("an empty editor is one empty paragraph, and it is a valid document", () => {
    expect(vazio()).toEqual({ v: 1, blocks: [{ k: "p", runs: [] }] })
    expect(lerRich(vazio())).not.toBeNull()
  })

  it("typing inserts at the caret and moves it", () => {
    const r = inserir(vazio(), em(0, 0), "Olá")
    expect(textoSimples(r.doc)).toBe("Olá")
    expect(r.sel).toEqual(em(0, 3))
  })

  it("a line break splits the block; the caret goes to the start of the new one", () => {
    let r = inserir(vazio(), em(0, 0), "abcd")
    r = inserir(r.doc, em(0, 2), "\n")
    expect(r.doc.blocks.map((b) => b.runs.map((x) => x.t).join(""))).toEqual(["ab", "cd"])
    expect(r.sel).toEqual(em(1, 0))
  })

  it("Enter in a list item continues the list; Enter in an empty item leaves it", () => {
    let r = inserir(vazio(), em(0, 0), "um")
    let doc = definirBloco(r.doc, em(0, 0), "ul")
    r = inserir(doc, em(0, 2), "\n")
    expect(r.doc.blocks.map((b) => b.k)).toEqual(["ul", "ul"])
    r = inserir(r.doc, r.sel, "\n")
    expect(r.doc.blocks.map((b) => b.k)).toEqual(["ul", "p"])
    // A title is followed by a normal paragraph.
    doc = definirBloco(inserir(vazio(), em(0, 0), "T").doc, em(0, 0), "title")
    expect(inserir(doc, em(0, 1), "\n").doc.blocks.map((b) => b.k)).toEqual(["title", "p"])
  })

  it("typing inside a range replaces it", () => {
    const r = inserir(docDeTexto("um dois três"), de(0, 3, 0, 7), "X")
    expect(textoSimples(r.doc)).toBe("um X três")
  })

  it("backspace deletes a character, and at the start of a block joins it to the previous one", () => {
    let r = apagar(docDeTexto("ab\ncd"), em(1, 1), "tras")
    expect(textoSimples(r.doc)).toBe("ab\nd")
    r = apagar(r.doc, em(1, 0), "tras")
    expect(textoSimples(r.doc)).toBe("abd")
    expect(r.sel).toEqual(em(0, 2))
  })

  it("backspace at the start of a list item turns it into a paragraph first", () => {
    const doc = definirBloco(docDeTexto("a\nb"), em(1, 0), "ol")
    const r = apagar(doc, em(1, 0), "tras")
    expect(r.doc.blocks.map((b) => b.k)).toEqual(["p", "p"])
    expect(textoSimples(r.doc)).toBe("a\nb")
  })

  it("delete forward and by word", () => {
    expect(textoSimples(apagar(docDeTexto("abc"), em(0, 1), "frente").doc)).toBe("ac")
    expect(textoSimples(apagar(docDeTexto("um dois"), em(0, 7), "tras", "palavra").doc)).toBe("um ")
  })

  it("a mark toggles over a range: on where missing, off where all have it", () => {
    let doc = docDeTexto("abcdef")
    doc = alternarMarca(doc, de(0, 1, 0, 3), "b")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "a" }, { t: "bc", m: ["b"] }, { t: "def" }])
    doc = alternarMarca(doc, de(0, 0, 0, 4), "b")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "abcd", m: ["b"] }, { t: "ef" }])
    doc = alternarMarca(doc, de(0, 0, 0, 4), "b")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "abcdef" }])
  })

  it("marks keep a fixed order, so equal styles merge", () => {
    let doc = alternarMarca(docDeTexto("ab"), de(0, 0, 0, 1), "i")
    doc = alternarMarca(doc, de(0, 0, 0, 1), "b")
    doc = alternarMarca(doc, de(0, 1, 0, 2), "b")
    doc = alternarMarca(doc, de(0, 1, 0, 2), "i")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "ab", m: ["b", "i"] }])
  })

  it("typing with a style writes runs with that style (pending marks at a collapsed caret)", () => {
    const r = inserir(docDeTexto("a"), em(0, 1), "b", { m: ["u"], c: "red" })
    expect(r.doc.blocks[0]?.runs).toEqual([{ t: "a" }, { t: "b", m: ["u"], c: "red" }])
  })

  it("colour is a named token over a range, and Default removes it", () => {
    let doc = definirCor(docDeTexto("abc"), de(0, 0, 0, 2), "teal")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "ab", c: "teal" }, { t: "c" }])
    doc = definirCor(doc, de(0, 0, 0, 3), undefined)
    expect(doc.blocks[0]?.runs).toEqual([{ t: "abc" }])
  })

  it("a link is http(s) only; anything else is refused", () => {
    const doc = definirLigacao(docDeTexto("site"), de(0, 0, 0, 4), "https://example.org")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "site", a: "https://example.org" }])
    expect(() => definirLigacao(docDeTexto("x"), de(0, 0, 0, 1), "javascript:alert(1)")).toThrow("this link is not valid")
  })

  it("the block kind applies to every block in the range, and toggles lists and quotes back to paragraphs", () => {
    let doc = definirBloco(docDeTexto("a\nb\nc"), de(0, 0, 1, 1), "quote")
    expect(doc.blocks.map((b) => b.k)).toEqual(["quote", "quote", "p"])
    doc = definirBloco(doc, de(0, 0, 1, 0), "quote")
    expect(doc.blocks.map((b) => b.k)).toEqual(["p", "p", "p"])
  })

  it("the toolbar state reads what covers the whole selection", () => {
    const doc = alternarMarca(docDeTexto("abcd"), de(0, 0, 0, 2), "b")
    expect(estadoDaSeleccao(doc, de(0, 0, 0, 2)).marcas).toEqual(["b"])
    expect(estadoDaSeleccao(doc, de(0, 0, 0, 4)).marcas).toEqual([])
    // At a caret, the style of the character before it.
    expect(estadoDaSeleccao(doc, em(0, 1)).marcas).toEqual(["b"])
    expect(estadoDaSeleccao(doc, em(0, 0)).bloco).toBe("p")
  })

  it("normalising merges equal neighbours and drops empty runs, and the result always validates", () => {
    const sujo: RichDoc = { v: 1, blocks: [{ k: "p", runs: [{ t: "a" }, { t: "" }, { t: "b" }, { t: "c", m: [] }] }] }
    expect(normalizar(sujo).blocks[0]?.runs).toEqual([{ t: "abc" }])
    expect(lerRich(normalizar({ v: 1, blocks: [] }))).not.toBeNull()
  })

  it("plain text becomes paragraphs, one per line", () => {
    expect(docDeTexto("a\n\nb").blocks).toEqual([
      { k: "p", runs: [{ t: "a" }] },
      { k: "p", runs: [] },
      { k: "p", runs: [{ t: "b" }] },
    ])
  })

  it("a selection given backwards works the same as forwards", () => {
    const doc = alternarMarca(docDeTexto("abcd"), de(0, 3, 0, 1), "s")
    expect(doc.blocks[0]?.runs).toEqual([{ t: "a" }, { t: "bc", m: ["s"] }, { t: "d" }])
  })
})
