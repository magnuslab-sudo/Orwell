/**
 * The model of the post editor: pure operations on a `RichDoc`.
 *
 * The editor is model-first (decision 3, 2026-11-30): this document is
 * the only source of truth. Every keystroke, paste and toolbar action is an
 * operation here, and the DOM is drawn from the result. Nothing reads HTML,
 * nothing writes HTML.
 *
 * Positions are `{ b, o }`: block index and UTF-16 offset inside the block's
 * text, the same unit the DOM selection uses. A block is worked on as one
 * style per code unit and compressed back to runs; at 4200 characters that is
 * cheap, and it makes every range operation obviously correct.
 */
import {
  eCorRica,
  eLigacaoRica,
  eMarcaRica,
  eTipoDeBloco,
  MARCAS_RICAS,
  RICH_VERSAO,
  type BlocoRico,
  type CorRica,
  type CorridaRica,
  type MarcaRica,
  type RichDoc,
  type TipoDeBloco,
} from "@enclave/protocol"

export interface Posicao {
  b: number
  o: number
}

export interface Seleccao {
  ancora: Posicao
  foco: Posicao
}

/** The style of a piece of text: everything a run carries except the text. */
export interface Estilo {
  m?: MarcaRica[]
  c?: CorRica
  a?: string
}

export interface Resultado {
  doc: RichDoc
  sel: Seleccao
}

/** Error thrown by `definirLigacao`; translated by the catalogue. */
export const ERRO_LIGACAO_INVALIDA = "this link is not valid"

export function vazio(): RichDoc {
  return { v: RICH_VERSAO, blocks: [{ k: "p", runs: [] }] }
}

export const caret = (p: Posicao): Seleccao => ({ ancora: p, foco: p })

function antes(a: Posicao, b: Posicao): boolean {
  return a.b < b.b || (a.b === b.b && a.o < b.o)
}

/** The selection as [start, end]. */
export function ordenar(sel: Seleccao): [Posicao, Posicao] {
  return antes(sel.foco, sel.ancora) ? [sel.foco, sel.ancora] : [sel.ancora, sel.foco]
}

export function colapsada(sel: Seleccao): boolean {
  return sel.ancora.b === sel.foco.b && sel.ancora.o === sel.foco.o
}

export function textoDoBloco(bloco: BlocoRico): string {
  return bloco.runs.map((corrida) => corrida.t).join("")
}

/** The plain text of the document, blocks joined by line feeds. */
export function textoSimples(doc: RichDoc): string {
  return doc.blocks.map(textoDoBloco).join("\n")
}

/** How many characters count against the 4200 limit: the text of every run. */
export function caracteres(doc: RichDoc): number {
  return doc.blocks.reduce((total, bloco) => total + textoDoBloco(bloco).length, 0)
}

// ------------------------------------------------------------- styles

function estiloLimpo(estilo: Estilo): Estilo {
  const limpo: Estilo = {}
  const marcas = MARCAS_RICAS.filter((marca) => estilo.m?.includes(marca))
  if (marcas.length > 0) limpo.m = marcas
  if (estilo.c) limpo.c = estilo.c
  if (estilo.a) limpo.a = estilo.a
  return limpo
}

function chaveDoEstilo(estilo: Estilo): string {
  const limpo = estiloLimpo(estilo)
  return `${(limpo.m ?? []).join("")}|${limpo.c ?? ""}|${limpo.a ?? ""}`
}

/** The style of a run, reading only what this version knows (the schema is read-tolerant). */
function estiloDe(corrida: CorridaRica): Estilo {
  const marcas = (corrida.m ?? []).filter(eMarcaRica)
  return estiloLimpo({
    ...(marcas.length > 0 ? { m: marcas } : {}),
    ...(eCorRica(corrida.c) ? { c: corrida.c } : {}),
    ...(corrida.a ? { a: corrida.a } : {}),
  })
}

/** A block kind this version knows; anything else is a paragraph (plan 2.2). */
export function tipoDe(bloco: BlocoRico | undefined): TipoDeBloco {
  return bloco && eTipoDeBloco(bloco.k) ? bloco.k : "p"
}

/** One block opened up: one style per UTF-16 code unit. */
interface BlocoAberto {
  k: TipoDeBloco
  texto: string
  estilos: Estilo[]
}

function abrir(bloco: BlocoRico): BlocoAberto {
  const estilos: Estilo[] = []
  for (const corrida of bloco.runs) {
    const estilo = estiloDe(corrida)
    for (let i = 0; i < corrida.t.length; i++) estilos.push(estilo)
  }
  return { k: tipoDe(bloco), texto: textoDoBloco(bloco), estilos }
}

function fechar(aberto: BlocoAberto): BlocoRico {
  const runs: CorridaRica[] = []
  let inicio = 0
  for (let i = 1; i <= aberto.texto.length; i++) {
    const fim = i === aberto.texto.length
    if (!fim && chaveDoEstilo(aberto.estilos[i] ?? {}) === chaveDoEstilo(aberto.estilos[inicio] ?? {})) continue
    runs.push({ t: aberto.texto.slice(inicio, i), ...estiloLimpo(aberto.estilos[inicio] ?? {}) })
    inicio = i
  }
  return { k: aberto.k, runs }
}

/** Merge equal neighbours, drop empty runs, keep at least one block. */
export function normalizar(doc: RichDoc): RichDoc {
  const blocks = doc.blocks.map((bloco) => fechar(abrir(bloco)))
  return { v: RICH_VERSAO, blocks: blocks.length > 0 ? blocks : [{ k: "p", runs: [] }] }
}

/** Plain text as paragraphs, one per line. Used for pasted text and old drafts. */
export function docDeTexto(texto: string): RichDoc {
  return normalizar({ v: RICH_VERSAO, blocks: texto.split("\n").map((linha) => ({ k: "p" as const, runs: [{ t: linha }] })) })
}

// ------------------------------------------------------------- edits

function abrirTudo(doc: RichDoc): BlocoAberto[] {
  return doc.blocks.map(abrir)
}

function fecharTudo(blocos: BlocoAberto[]): RichDoc {
  return normalizar({ v: RICH_VERSAO, blocks: blocos.map(fechar) })
}

function limitar(doc: RichDoc, p: Posicao): Posicao {
  const b = Math.max(0, Math.min(p.b, doc.blocks.length - 1))
  const bloco = doc.blocks[b]
  const o = Math.max(0, Math.min(p.o, bloco ? textoDoBloco(bloco).length : 0))
  return { b, o }
}

/** Remove the selected range; returns the blocks and the caret where it was. */
function removerIntervalo(blocos: BlocoAberto[], sel: Seleccao): Posicao {
  const [inicio, fim] = ordenar(sel)
  if (inicio.b === fim.b && inicio.o === fim.o) return inicio
  const primeiro = blocos[inicio.b] as BlocoAberto
  const ultimo = blocos[fim.b] as BlocoAberto
  primeiro.texto = primeiro.texto.slice(0, inicio.o) + ultimo.texto.slice(fim.o)
  primeiro.estilos = [...primeiro.estilos.slice(0, inicio.o), ...ultimo.estilos.slice(fim.o)]
  blocos.splice(inicio.b + 1, fim.b - inicio.b)
  return inicio
}

/** The style a new character takes at this caret: the one before it, else after. */
export function estiloNoCursor(doc: RichDoc, p: Posicao): Estilo {
  const bloco = doc.blocks[p.b]
  if (!bloco) return {}
  const aberto = abrir(bloco)
  // A link does not grow from its end: typing after it writes plain text.
  const estilo = aberto.estilos[p.o - 1] ?? aberto.estilos[p.o] ?? {}
  const { a: _ligacao, ...semLigacao } = estilo
  return p.o > 0 && p.o === aberto.texto.length ? semLigacao : estilo
}

/** Kinds that continue on Enter; the rest are followed by a paragraph. */
const CONTINUAM: ReadonlySet<TipoDeBloco> = new Set(["ul", "ol", "quote"])

/**
 * Insert text at the selection (replacing it). A line feed splits the block:
 * lists and quotes continue, an empty list item or quote becomes a paragraph,
 * and a large or title block is followed by a paragraph.
 */
export function inserir(doc: RichDoc, sel: Seleccao, texto: string, estilo?: Estilo): Resultado {
  const blocos = abrirTudo(doc)
  const seguro: Seleccao = { ancora: limitar(doc, sel.ancora), foco: limitar(doc, sel.foco) }
  const estiloUsado = estiloLimpo(estilo ?? estiloNoCursor(doc, ordenar(seguro)[0]))
  let p = removerIntervalo(blocos, seguro)
  const linhas = texto.replace(/\r\n?/g, "\n").split("\n")
  linhas.forEach((linha, indice) => {
    const bloco = blocos[p.b] as BlocoAberto
    if (indice > 0) {
      // Enter in an empty list item or quote leaves it.
      if (bloco.texto.length === 0 && CONTINUAM.has(bloco.k)) {
        bloco.k = "p"
      } else {
        const novo: BlocoAberto = {
          k: CONTINUAM.has(bloco.k) ? bloco.k : "p",
          texto: bloco.texto.slice(p.o),
          estilos: bloco.estilos.slice(p.o),
        }
        bloco.texto = bloco.texto.slice(0, p.o)
        bloco.estilos = bloco.estilos.slice(0, p.o)
        blocos.splice(p.b + 1, 0, novo)
        p = { b: p.b + 1, o: 0 }
      }
    }
    const actual = blocos[p.b] as BlocoAberto
    actual.texto = actual.texto.slice(0, p.o) + linha + actual.texto.slice(p.o)
    actual.estilos = [...actual.estilos.slice(0, p.o), ...Array.from({ length: linha.length }, () => estiloUsado), ...actual.estilos.slice(p.o)]
    p = { b: p.b, o: p.o + linha.length }
  })
  return { doc: fecharTudo(blocos), sel: caret(p) }
}

/** Where the previous word starts, the way text fields move by word. */
function inicioDaPalavra(texto: string, o: number): number {
  let i = o
  while (i > 0 && /\s/.test(texto[i - 1] ?? "")) i--
  while (i > 0 && !/\s/.test(texto[i - 1] ?? "")) i--
  return i
}

function fimDaPalavra(texto: string, o: number): number {
  let i = o
  while (i < texto.length && /\s/.test(texto[i] ?? "")) i++
  while (i < texto.length && !/\s/.test(texto[i] ?? "")) i++
  return i
}

/** How many code units the character before (or at) this offset takes: a surrogate pair is one character. */
function passo(texto: string, o: number, para: "tras" | "frente"): number {
  if (para === "tras") {
    const baixo = texto.charCodeAt(o - 1)
    return o >= 2 && baixo >= 0xdc00 && baixo <= 0xdfff ? 2 : 1
  }
  const alto = texto.charCodeAt(o)
  return alto >= 0xd800 && alto <= 0xdbff ? 2 : 1
}

/**
 * Backspace (`tras`) or Delete (`frente`). A range is removed whole. At the
 * start of a block, backspace first turns a list item, quote, large or title
 * back into a paragraph, then joins it to the previous block.
 */
export function apagar(doc: RichDoc, sel: Seleccao, para: "tras" | "frente", unidade: "caracter" | "palavra" = "caracter"): Resultado {
  const blocos = abrirTudo(doc)
  const seguro: Seleccao = { ancora: limitar(doc, sel.ancora), foco: limitar(doc, sel.foco) }
  if (!colapsada(seguro)) {
    const p = removerIntervalo(blocos, seguro)
    return { doc: fecharTudo(blocos), sel: caret(p) }
  }
  const p = seguro.foco
  const bloco = blocos[p.b] as BlocoAberto
  if (para === "tras") {
    if (p.o === 0) {
      if (bloco.k !== "p") {
        bloco.k = "p"
        return { doc: fecharTudo(blocos), sel: caret(p) }
      }
      if (p.b === 0) return { doc, sel: caret(p) }
      const anterior = blocos[p.b - 1] as BlocoAberto
      const fim = anterior.texto.length
      removerIntervalo(blocos, { ancora: { b: p.b - 1, o: fim }, foco: p })
      return { doc: fecharTudo(blocos), sel: caret({ b: p.b - 1, o: fim }) }
    }
    const inicio = unidade === "palavra" ? inicioDaPalavra(bloco.texto, p.o) : p.o - passo(bloco.texto, p.o, "tras")
    removerIntervalo(blocos, { ancora: { b: p.b, o: inicio }, foco: p })
    return { doc: fecharTudo(blocos), sel: caret({ b: p.b, o: inicio }) }
  }
  if (p.o === bloco.texto.length) {
    if (p.b === blocos.length - 1) return { doc, sel: caret(p) }
    removerIntervalo(blocos, { ancora: p, foco: { b: p.b + 1, o: 0 } })
    return { doc: fecharTudo(blocos), sel: caret(p) }
  }
  const fim = unidade === "palavra" ? fimDaPalavra(bloco.texto, p.o) : p.o + passo(bloco.texto, p.o, "frente")
  removerIntervalo(blocos, { ancora: p, foco: { b: p.b, o: fim } })
  return { doc: fecharTudo(blocos), sel: caret(p) }
}

/** Visit every styled code unit in the selection. */
function cadaEstilo(blocos: BlocoAberto[], sel: Seleccao, visitar: (bloco: BlocoAberto, i: number) => void): void {
  const [inicio, fim] = ordenar(sel)
  for (let b = inicio.b; b <= fim.b; b++) {
    const bloco = blocos[b]
    if (!bloco) continue
    const de = b === inicio.b ? inicio.o : 0
    const ate = b === fim.b ? fim.o : bloco.texto.length
    for (let i = de; i < ate; i++) visitar(bloco, i)
  }
}

/** Bold, italic, underline or strikethrough over a range: on where any is missing, off where all have it. */
export function alternarMarca(doc: RichDoc, sel: Seleccao, marca: MarcaRica): RichDoc {
  const blocos = abrirTudo(doc)
  let todos = true
  let algum = false
  cadaEstilo(blocos, sel, (bloco, i) => {
    algum = true
    if (!bloco.estilos[i]?.m?.includes(marca)) todos = false
  })
  if (!algum) return doc
  cadaEstilo(blocos, sel, (bloco, i) => {
    const actual = bloco.estilos[i] ?? {}
    const marcas = new Set(actual.m ?? [])
    if (todos) marcas.delete(marca)
    else marcas.add(marca)
    bloco.estilos[i] = estiloLimpo({ ...actual, m: [...marcas] })
  })
  return fecharTudo(blocos)
}

/** A named colour over a range; `undefined` is Default (the theme's ink). */
export function definirCor(doc: RichDoc, sel: Seleccao, cor: CorRica | undefined): RichDoc {
  const blocos = abrirTudo(doc)
  cadaEstilo(blocos, sel, (bloco, i) => {
    const { c: _antiga, ...resto } = bloco.estilos[i] ?? {}
    bloco.estilos[i] = estiloLimpo(cor ? { ...resto, c: cor } : resto)
  })
  return fecharTudo(blocos)
}

/** A link over a range (http or https only); `undefined` removes it. */
export function definirLigacao(doc: RichDoc, sel: Seleccao, endereco: string | undefined): RichDoc {
  if (endereco !== undefined && !eLigacaoRica(endereco)) throw new Error(ERRO_LIGACAO_INVALIDA)
  const blocos = abrirTudo(doc)
  cadaEstilo(blocos, sel, (bloco, i) => {
    const { a: _antiga, ...resto } = bloco.estilos[i] ?? {}
    bloco.estilos[i] = estiloLimpo(endereco ? { ...resto, a: endereco } : resto)
  })
  return fecharTudo(blocos)
}

/**
 * The kind of every block the selection touches. Lists and quotes toggle: when
 * every touched block already is one, they go back to paragraphs.
 */
export function definirBloco(doc: RichDoc, sel: Seleccao, k: TipoDeBloco): RichDoc {
  const [inicio, fim] = ordenar(sel)
  const tocados = doc.blocks.slice(inicio.b, fim.b + 1)
  const voltar = CONTINUAM.has(k) && tocados.every((bloco) => bloco.k === k)
  return normalizar({
    v: RICH_VERSAO,
    blocks: doc.blocks.map((bloco, indice) => (indice >= inicio.b && indice <= fim.b ? { ...bloco, k: voltar ? "p" : k } : bloco)),
  })
}

/** What the toolbar shows as on: marks and colour covering the whole selection, and the kind of the first block. */
export function estadoDaSeleccao(doc: RichDoc, sel: Seleccao): { marcas: MarcaRica[]; cor: CorRica | undefined; ligacao: string | undefined; bloco: TipoDeBloco } {
  const [inicio] = ordenar(sel)
  const bloco = tipoDe(doc.blocks[inicio.b])
  if (colapsada(sel)) {
    const estilo = estiloNoCursor(doc, sel.foco)
    return { marcas: estilo.m ?? [], cor: estilo.c, ligacao: estilo.a, bloco }
  }
  const blocos = abrirTudo(doc)
  const estilos: Estilo[] = []
  cadaEstilo(blocos, sel, (b, i) => estilos.push(b.estilos[i] ?? {}))
  const marcas = MARCAS_RICAS.filter((marca) => estilos.length > 0 && estilos.every((e) => e.m?.includes(marca)))
  const cor = estilos.length > 0 && estilos.every((e) => e.c === estilos[0]?.c) ? estilos[0]?.c : undefined
  const ligacao = estilos.length > 0 && estilos.every((e) => e.a === estilos[0]?.a) ? estilos[0]?.a : undefined
  return { marcas, cor, ligacao, bloco }
}

/** Replace one block's text and styles with what the DOM holds after an IME composition. */
export function substituirBloco(doc: RichDoc, b: number, bloco: BlocoRico): RichDoc {
  if (b < 0 || b >= doc.blocks.length) return doc
  return normalizar({ v: RICH_VERSAO, blocks: doc.blocks.map((actual, indice) => (indice === b ? bloco : actual)) })
}
