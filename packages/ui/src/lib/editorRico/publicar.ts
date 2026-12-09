import { captionDoRich, RICH_VERSAO, type BlocoRico, type RichDoc } from "@enclave/protocol"
import { normalizar, textoDoBloco, textoSimples } from "./modelo.js"

/** Does the document carry anything a plain caption cannot say? */
export function temFormatacao(doc: RichDoc): boolean {
  return doc.blocks.some((bloco) => bloco.k !== "p" || bloco.runs.some((corrida) => corrida.m?.length || corrida.c || corrida.a))
}

function semEspacosNaPonta(bloco: BlocoRico, lado: "inicio" | "fim"): BlocoRico {
  const runs = bloco.runs.map((corrida) => ({ ...corrida }))
  if (lado === "inicio") {
    while (runs[0] && !runs[0].t.trimStart()) runs.shift()
    if (runs[0]) runs[0].t = runs[0].t.trimStart()
  } else {
    while (runs.at(-1) && !runs.at(-1)?.t.trimEnd()) runs.pop()
    const ultimo = runs.at(-1)
    if (ultimo) ultimo.t = ultimo.t.trimEnd()
  }
  return { ...bloco, runs }
}

/** The document without empty blocks or spaces at either end: what a trimmed caption is for text. */
export function aparar(doc: RichDoc): RichDoc {
  const blocos = [...doc.blocks]
  while (blocos.length > 0 && !textoDoBloco(blocos[0] as BlocoRico).trim()) blocos.shift()
  while (blocos.length > 0 && !textoDoBloco(blocos.at(-1) as BlocoRico).trim()) blocos.pop()
  if (blocos.length === 0) return normalizar({ v: RICH_VERSAO, blocks: [] })
  blocos[0] = semEspacosNaPonta(blocos[0] as BlocoRico, "inicio")
  blocos[blocos.length - 1] = semEspacosNaPonta(blocos.at(-1) as BlocoRico, "fim")
  return normalizar({ v: RICH_VERSAO, blocks: blocos })
}

/**
 * What the composer sends: a caption, plus `rich` only when there is
 * formatting. A plain post stays exactly what it was before formatting
 * existed. With formatting, the caption is `captionDoRich(rich)`, the reading
 * every older client draws, and the core refuses anything else.
 */
export function leituraParaEnviar(doc: RichDoc): { caption: string; rich?: RichDoc } {
  const aparado = aparar(doc)
  if (!temFormatacao(aparado)) return { caption: textoSimples(aparado) }
  return { caption: captionDoRich(aparado), rich: aparado }
}
