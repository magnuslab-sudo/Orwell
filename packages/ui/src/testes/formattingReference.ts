/**
 * The formatting parser as it was before it became linear (1.3.29), kept as
 * the reference the new one must agree with on short bodies. Test-only: it is
 * cubic on long bodies, which is the reason it was replaced.
 */
import { ENDERECO_FONTE, type Pedaco } from "../lib/formatacao.js"
import { MENTION_ADDRESS } from "../lib/mentions.js"

const ENDERECOS = new RegExp(ENDERECO_FONTE, "gi")

function zonasProtegidas(texto: string): [number, number][] {
  const zonas: [number, number][] = []
  for (const expressao of [ENDERECOS, MENTION_ADDRESS]) {
    expressao.lastIndex = 0
    for (let achado = expressao.exec(texto); achado !== null; achado = expressao.exec(texto)) {
      zonas.push([achado.index, achado.index + achado[0].length])
      // A pattern without `g` never advances and `exec` returned the same match
      // forever. Both have `g`, and this line is insurance against the day
      // someone removes the flag.
      if (!expressao.global) break
    }
    expressao.lastIndex = 0
  }
  return zonas
}

/** Is this index inside an address or a mention? */
function protegido(zonas: [number, number][], indice: number): boolean {
  return zonas.some(([inicio, fim]) => indice >= inicio && indice < fim)
}

function espaco(caractere: string | undefined): boolean {
  return caractere === undefined || /\s/.test(caractere)
}

/**
 * The attachment rule, which is what saves the arithmetic.
 *
 * A marker only OPENS if it is attached to what comes next, and only CLOSES if
 * it is attached to what comes before. It is the Markdown rule, and it exists for
 * a reason you see in an example: `5 * 4 * 3` are two multiplications, and without it
 * the " 4 " in the middle would be italic. Nobody writes `*4*` with spaces inside
 * when they want italic, and everyone writes `5 * 4` when they want to multiply.
 */
function abre(texto: string, indice: number, marcador: string): boolean {
  return !espaco(texto[indice + marcador.length])
}

/**
 * Search for the closing marker, skipping protected zones.
 *
 * Returns the index where it starts, or -1. A marker that only opens stays
 * literal text, never consume the rest of the sentence looking for a pair that does not exist.
 */
function procurarFecho(
  texto: string,
  marcador: string,
  desde: number,
  zonas: [number, number][],
  exigirEncosto: boolean,
): number {
  for (let i = desde; i <= texto.length - marcador.length; i++) {
    if (protegido(zonas, i)) continue
    if (!texto.startsWith(marcador, i)) continue
    // Attached to what comes before, or it closes nothing, and keep
    // searching instead of giving up: `*a * b*` closes at the last one, not the middle one.
    if (exigirEncosto && espaco(texto[i - 1])) continue
    return i
  }
  return -1
}

/** Append text to the last chunk if it is already text. Avoids a list of letters. */
function acrescentarTexto(pedacos: Pedaco[], texto: string): void {
  if (texto === "") return
  const ultimo = pedacos[pedacos.length - 1]
  if (ultimo && ultimo.tipo === "texto") ultimo.texto += texto
  else pedacos.push({ tipo: "texto", texto })
}

/**
 * The text of a message, in chunks with type.
 *
 * Scans left to right and never goes back. Each marker either closes, and
 * then opens a chunk, or does not close, and then it is a letter like the rest. That
 * is the rule that guarantees nothing written disappears from the screen.
 */
export function parseFormattingReference(texto: string): Pedaco[] {
  return analisar(texto, zonasProtegidas(texto), 0, texto.length)
}

function analisar(texto: string, zonas: [number, number][], inicio: number, fim: number): Pedaco[] {
  const pedacos: Pedaco[] = []
  let i = inicio

  while (i < fim) {
    if (protegido(zonas, i)) {
      // Inside an address or mention: copy as-is until it ends. The
      // `RichText` transforms them afterward, and transforms them from the text.
      const zona = zonas.find(([de, ate]) => i >= de && i < ate)
      const ate = Math.min(zona?.[1] ?? i + 1, fim)
      acrescentarTexto(pedacos, texto.slice(i, ate))
      i = ate
      continue
    }

    // Code first: what is between backticks is literal, and literal means
    // the asterisks inside do not count either.
    // The backtick does not require attachment: a command often starts and ends
    // with space, and `` ` ls -la ` `` is something people write.
    if (texto[i] === "`") {
      const fecho = procurarFecho(texto, "`", i + 1, zonas, false)
      if (fecho !== -1 && fecho < fim && fecho > i + 1) {
        pedacos.push({ tipo: "codigo", texto: texto.slice(i + 1, fecho) })
        i = fecho + 1
        continue
      }
    }

    // `**` before `*`: the other way around, bold would read as two empty
    // italics attached.
    if (texto.startsWith("**", i) && abre(texto, i, "**")) {
      const fecho = procurarFecho(texto, "**", i + 2, zonas, true)
      if (fecho !== -1 && fecho + 2 <= fim && fecho > i + 2) {
        pedacos.push({ tipo: "forte", filhos: analisar(texto, zonas, i + 2, fecho) })
        i = fecho + 2
        continue
      }
    }

    if (texto[i] === "*" && abre(texto, i, "*")) {
      const fecho = procurarFecho(texto, "*", i + 1, zonas, true)
      if (fecho !== -1 && fecho < fim && fecho > i + 1) {
        pedacos.push({ tipo: "enfase", filhos: analisar(texto, zonas, i + 1, fecho) })
        i = fecho + 1
        continue
      }
    }

    // Risk and tilde work the same way as asterisks: two characters, one on each side, and nothing happens if they don't close. A lone `~` or `|` never reaches here because we only look at pairs, that's what saves `~/notas` and `a | b`.
    if (texto.startsWith("~~", i) && abre(texto, i, "~~")) {
      const fecho = procurarFecho(texto, "~~", i + 2, zonas, true)
      if (fecho !== -1 && fecho + 2 <= fim && fecho > i + 2) {
        pedacos.push({ tipo: "rasurado", filhos: analisar(texto, zonas, i + 2, fecho) })
        i = fecho + 2
        continue
      }
    }

    if (texto.startsWith("||", i) && abre(texto, i, "||")) {
      const fecho = procurarFecho(texto, "||", i + 2, zonas, true)
      if (fecho !== -1 && fecho + 2 <= fim && fecho > i + 2) {
        pedacos.push({ tipo: "spoiler", filhos: analisar(texto, zonas, i + 2, fecho) })
        i = fecho + 2
        continue
      }
    }

    // Nothing opened: it is a letter. A marker without a pair lands here and
    // draws as-is, which is what whoever wrote `2 * 3` expects to see.
    acrescentarTexto(pedacos, texto[i] ?? "")
    i += 1
  }

  return pedacos
}
