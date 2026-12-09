import { describe, expect, it } from "vitest"
import { captionDoRich } from "@enclave/protocol"
import { docDeTexto, alternarMarca } from "./modelo.js"
import { leituraParaEnviar, temFormatacao } from "./publicar.js"

describe("editorRico/publicar: what leaves the composer", () => {
  it("plain text goes as a caption only, trimmed, with no `rich`", () => {
    expect(leituraParaEnviar(docDeTexto("\n  olá\nmundo  \n\n"))).toEqual({ caption: "olá\nmundo" })
  })

  it("formatted text goes as `rich` plus its plain reading, which the core checks", () => {
    const doc = alternarMarca(docDeTexto("\nnegrito\n"), { ancora: { b: 1, o: 0 }, foco: { b: 1, o: 7 } }, "b")
    const saida = leituraParaEnviar(doc)
    expect(saida.rich?.blocks).toEqual([{ k: "p", runs: [{ t: "negrito", m: ["b"] }] }])
    expect(saida.caption).toBe(captionDoRich(saida.rich!))
    expect(saida.caption).toBe("**negrito**")
  })

  it("knows formatting from plain paragraphs", () => {
    expect(temFormatacao(docDeTexto("a\nb"))).toBe(false)
    expect(temFormatacao({ v: 1, blocks: [{ k: "quote", runs: [{ t: "a" }] }] })).toBe(true)
    expect(temFormatacao({ v: 1, blocks: [{ k: "p", runs: [{ t: "a", c: "red" }] }] })).toBe(true)
  })

  it("an empty document reads as an empty caption", () => {
    expect(leituraParaEnviar(docDeTexto(""))).toEqual({ caption: "" })
  })
})
