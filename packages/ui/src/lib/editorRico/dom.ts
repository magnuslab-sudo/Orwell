/**
 * The editor's DOM, drawn from the model and read back through a whitelist.
 *
 * Drawing uses `createElement` and `textContent` only: no `innerHTML`, no
 * HTML string anywhere. Reading (after an IME composition, where the browser
 * writes the DOM itself) keeps only text and the styles this module drew: an
 * element it does not know contributes its text and nothing else.
 */
import { eCorRica, eMarcaRica, RICH_VERSAO, type BlocoRico, type CorridaRica, type MarcaRica, type RichDoc } from "@enclave/protocol"
import type { Posicao } from "./modelo.js"

export const ATRIBUTO_BLOCO = "data-bloco"

/** Draw the document into the editor root, replacing what was there. */
export function desenhar(raiz: HTMLElement, doc: RichDoc): void {
  const documento = raiz.ownerDocument
  let numero = 0
  const blocos = doc.blocks.map((bloco, indice) => {
    const el = documento.createElement("div")
    el.className = `er-bloco er-${bloco.k}`
    el.setAttribute(ATRIBUTO_BLOCO, String(indice))
    // Numbered items count within a run of consecutive numbered blocks.
    numero = bloco.k === "ol" ? numero + 1 : 0
    if (bloco.k === "ol") el.setAttribute("data-n", String(numero))
    for (const corrida of bloco.runs) el.append(desenharCorrida(documento, corrida))
    // An empty block holds a line break so the caret has somewhere to sit.
    if (bloco.runs.length === 0) el.append(documento.createElement("br"))
    return el
  })
  raiz.replaceChildren(...blocos)
}

function desenharCorrida(documento: Document, corrida: CorridaRica): HTMLElement {
  const span = documento.createElement("span")
  const classes = (corrida.m ?? []).map((marca) => `er-${marca}`)
  if (corrida.c) classes.push(`tinta-${corrida.c}`)
  if (corrida.a) {
    classes.push("er-ligacao")
    // The destination as a tooltip, never a live link inside the editor.
    span.title = corrida.a
    span.setAttribute("data-a", corrida.a)
  }
  if (classes.length > 0) span.className = classes.join(" ")
  span.textContent = corrida.t
  return span
}

/** The block element that holds this node, if it is inside the editor root. */
export function blocoDe(raiz: HTMLElement, no: Node | null): HTMLElement | null {
  let actual: Node | null = no
  while (actual && actual !== raiz) {
    if (actual instanceof HTMLElement && actual.hasAttribute(ATRIBUTO_BLOCO) && actual.parentNode === raiz) return actual
    actual = actual.parentNode
  }
  return null
}

function textosDe(el: Node): Text[] {
  const andar = el.ownerDocument?.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const textos: Text[] = []
  let no = andar?.nextNode() ?? null
  while (no) {
    textos.push(no as Text)
    no = andar?.nextNode() ?? null
  }
  return textos
}

/** A DOM point (node, offset) as a model position, or null outside the editor. */
export function posicaoDoDom(raiz: HTMLElement, no: Node, offset: number): Posicao | null {
  // The root itself: offset counts blocks.
  if (no === raiz) {
    const filhos = [...raiz.children]
    if (filhos.length === 0) return { b: 0, o: 0 }
    if (offset >= filhos.length) {
      const ultimo = filhos[filhos.length - 1] as HTMLElement
      return { b: filhos.length - 1, o: textosDe(ultimo).reduce((n, t) => n + t.data.length, 0) }
    }
    return { b: offset, o: 0 }
  }
  const bloco = blocoDe(raiz, no)
  if (!bloco) return null
  const b = Number(bloco.getAttribute(ATRIBUTO_BLOCO))
  // The text between the start of the block and the point: a range counts text only.
  const intervalo = raiz.ownerDocument.createRange()
  intervalo.setStart(bloco, 0)
  intervalo.setEnd(no, offset)
  return { b, o: intervalo.toString().length }
}

/** A model position as a DOM point. */
export function pontoDoDom(raiz: HTMLElement, p: Posicao): [Node, number] {
  const bloco = raiz.querySelector(`:scope > [${ATRIBUTO_BLOCO}="${p.b}"]`)
  if (!bloco) return [raiz, raiz.childNodes.length]
  let resto = p.o
  const textos = textosDe(bloco)
  for (const texto of textos) {
    if (resto <= texto.data.length) return [texto, resto]
    resto -= texto.data.length
  }
  const ultimo = textos[textos.length - 1]
  return ultimo ? [ultimo, ultimo.data.length] : [bloco, 0]
}

/**
 * Read one block element back into a block, through the whitelist: text, plus
 * the marks and colour this module draws as classes, plus a link only if it is
 * in `data-a` and valid (the model checks validity on the next normalise).
 */
export function lerBloco(el: HTMLElement, k: BlocoRico["k"]): BlocoRico {
  const runs: CorridaRica[] = []
  for (const texto of textosDe(el)) {
    if (!texto.data) continue
    const marcas = new Set<MarcaRica>()
    let cor: CorridaRica["c"]
    let ligacao: string | undefined
    let pai = texto.parentElement
    while (pai && pai !== el) {
      for (const classe of pai.classList) {
        if (classe.startsWith("er-") && eMarcaRica(classe.slice(3))) marcas.add(classe.slice(3) as MarcaRica)
        if (classe.startsWith("tinta-") && !cor && eCorRica(classe.slice(6))) cor = classe.slice(6) as CorridaRica["c"]
      }
      ligacao ??= pai.getAttribute("data-a") ?? undefined
      pai = pai.parentElement
    }
    runs.push({
      t: texto.data.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ""),
      ...(marcas.size > 0 ? { m: [...marcas] } : {}),
      ...(cor ? { c: cor } : {}),
      ...(ligacao ? { a: ligacao } : {}),
    })
  }
  return { k, runs }
}

/** Read every block back (used when the DOM and the model may disagree). */
export function lerDoc(raiz: HTMLElement, anterior: RichDoc): RichDoc {
  const blocos = [...raiz.querySelectorAll<HTMLElement>(`:scope > [${ATRIBUTO_BLOCO}]`)]
  return {
    v: RICH_VERSAO,
    blocks: blocos.map((el, i) => lerBloco(el, anterior.blocks[Number(el.getAttribute(ATRIBUTO_BLOCO))]?.k ?? anterior.blocks[i]?.k ?? "p")),
  }
}
