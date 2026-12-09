import { CORES_RICAS, eCorRica, eTipoDeBloco, textoDoRich, type CorRica, type RichDoc } from "@enclave/protocol"
import { corDaPessoa } from "../../lib/corDaPessoa.js"
import type { ChatMessage } from "../../types.js"
import { richDoPayload } from "./TextoRico.js"

/**
 * The tile shape of a text post (approved profile mockup, 12/2026, board
 * "Text posts"). A text post picks its shape from its content, so it sits in a
 * row of photos like one more picture:
 *
 * - `curta`: up to `CURTO_MAX` characters, one line, no heading, no question
 *   in it. Square, display serif, large, with an accent quote mark.
 * - `simples`: no heading, up to `NOTA_MAX` (a question, short news, a few
 *   lines). Square, sans, medium.
 * - `nota`: a heading (the post title, or a first "title" block) and up to
 *   `NOTA_MAX` in all. 4:5, a "NOTE" label, serif heading, sans body.
 * - `longa`: over `NOTA_MAX`. 4:5 with the start of the text, a fade and
 *   "Read more · N min"; the whole text opens in Focus.
 *
 * Text is the only thing a tile may shorten; media never.
 *
 * The ground is a tint of one of the 12 colours: the first the author used in
 * the text, else the author's own colour (`corDaPessoa`, the same on every
 * device). Nothing new travels: the colour is read from what the post already
 * carries. Pure: no DOM.
 */
export type FormaDoTexto = "curta" | "simples" | "nota" | "longa"

/** A text up to this many characters can be a short quote. */
export const CURTO_MAX = 140
/** A note (with heading) or a plain text up to this many characters fits its tile whole. */
export const NOTA_MAX = 400
/** Reading speed for "Read more · N min", in words per minute. */
const PALAVRAS_POR_MINUTO = 200

export interface TextoDoLadrilho {
  forma: FormaDoTexto
  /** The tile's box ratio: 1 for a square, 4:5 for a note or a long text. */
  racio: number
  /** One of the 12 named colours. */
  cor: CorRica
  /** The heading, when there is one. */
  titulo: string | null
  /** The formatted body without the heading block, when the post is formatted. */
  corpo: RichDoc | null
  /** The plain body without the heading: the reading for unformatted posts. */
  texto: string
  /** Minutes to read the whole text, at least 1. */
  minutos: number
}

function primeiraCor(doc: RichDoc | null): CorRica | null {
  for (const bloco of doc?.blocks ?? []) for (const corrida of bloco.runs) if (eCorRica(corrida.c)) return corrida.c
  return null
}

export function formaDoTexto(payload: ChatMessage["payload"], autor: string): TextoDoLadrilho {
  const doc = richDoPayload(payload)
  const primeiro = doc?.blocks.find((bloco) => bloco.runs.some((corrida) => corrida.t.trim() !== ""))
  const tituloDoDoc = primeiro && eTipoDeBloco(primeiro.k) && primeiro.k === "title" ? primeiro.runs.map((c) => c.t).join("").trim() : ""
  const tituloProprio = typeof payload.title === "string" ? payload.title.trim() : ""
  const titulo = tituloProprio || tituloDoDoc || null
  // With the heading taken from the document, the body is what follows it.
  const corpo = doc && tituloDoDoc && !tituloProprio ? { ...doc, blocks: doc.blocks.filter((bloco) => bloco !== primeiro) } : doc
  const inteiro = (doc ? textoDoRich(doc) : (payload.caption ?? "")).trim()
  const texto = (corpo ? textoDoRich(corpo) : inteiro).trim()
  const tamanho = inteiro.length + (tituloProprio ? tituloProprio.length : 0)
  const palavras = `${titulo ?? ""} ${texto}`.split(/\s+/).filter(Boolean).length
  const minutos = Math.max(1, Math.ceil(palavras / PALAVRAS_POR_MINUTO))

  let forma: FormaDoTexto
  if (tamanho > NOTA_MAX) forma = "longa"
  else if (titulo) forma = "nota"
  else if (tamanho <= CURTO_MAX && !inteiro.includes("\n") && !inteiro.includes("?")) forma = "curta"
  else forma = "simples"

  const cor = primeiraCor(doc) ?? (CORES_RICAS[corDaPessoa(autor)] as CorRica)
  return { forma, racio: forma === "nota" || forma === "longa" ? 4 / 5 : 1, cor, titulo, corpo, texto, minutos }
}
