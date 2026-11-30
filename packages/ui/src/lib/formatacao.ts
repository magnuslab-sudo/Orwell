/**
 * Bold, italic, code, strikethrough, and spoiler within message text.
 *
 * **This returns a tree, never markup.** It is the same rule that `RichText`
 * already followed for links and mentions, and it is written at the top of that
 * file: text is split into pieces and pieces become React elements. An interpreted
 * HTML string would solve this in three lines and open the door that the rest of
 * the product spends time closing. Here there is no string being interpreted,  * there is a list of pieces, each with a type.
 *
 * **None of this touches the protocol.** Formatting lives in the text the person
 * wrote and is interpreted on read. The body stays body, and a client that does not
 * know this shows the asterisks, which degrades gracefully.
 *
 * **The syntax is Markdown, which everyone already writes:**
 *
 *   `**negrito**` · `*itálico*` · `` `código` `` · `~~rasurado~~` · `||coberto||`
 *
 * **The two new markers are TWO characters, and that is not aesthetics.** A `~`
 * alone is in `~/documentos` and in an approximation (`~5 minutos`); a `|` alone is in any
 * table and in any command with a pipe through it. Any one of them counting as
 * syntax would break text that people write every day, which is the same argument
 * for underline, below.
 *
 * **And underline is NOT italic**, unlike Markdown and Discord. It is the most
 * important decision in this file and it is because of links: `exemplo.pt/a_b_c` is a
 * common path, and in a product where links are clickable, making it italic would
 * break it in front of whoever wrote it. Asterisks almost never appear in a link;
 * underscores appear every day. One less syntax is worth more than a broken link.
 *
 * **Links and mentions are PROTECTED zones.** Markers that fall inside do not
 * count, see `zonasProtegidas`. Without that, a `https://a.pt/x*y*z` would have the middle in italic
 * and the link broken. And the opposite had to work too: `**vê https://a.pt**` becomes bold
 * WITH the link inside it clickable, because the protection is about markers,
 * not text.
 */

import { MENTION_ADDRESS } from "./mentions.js"

/**
 * What counts as a web address, in one declaration.
 *
 * Exported as SOURCE not as `RegExp` on purpose: an expression with `g` carries
 * a mutable `lastIndex`, and two parts of the code sharing the same object would
 * end up stepping on each other's search. Each place builds its own from here,
 * and the grammar stays one, `RichText` imports this instead of having a copy.
 *
 * **The backtick is among the excluded characters, and it was not.** A
 * `` `curl https://exemplo.pt` `` made the address swallow the closing backtick;
 * the code block would not close and the command showed up as a link to a place
 * with a backtick at the end. No real address has backticks, and the price of
 * excluding them is zero.
 *
 * **The pipe came through the same door and the same day as the spoiler.** A
 * `||vê https://exemplo.pt||` made the address swallow both closing pipes: the
 * spoiler never closed, and what showed up was a link to a place with two pipes
 * at the end, visible, when it should have been hidden. A bare `|` in an
 * address is invalid by RFC 3986 (anyone who needs it writes `%7C`), so the
 * price is zero again.
 *
 * **The tilde is NOT excluded, and that is the difference that matters.** `~`
 * is a legitimate address character, `exemplo.pt/~alguem` is a timeless personal
 * page, and that is why strikethrough inside an address resolves through the
 * protected zone not grammar. See the test for `a~~b~~c`.
 */
export const ENDERECO_FONTE = String.raw`(?:https?:\/\/|www\.)[^\s<>"')\]}\`|]+`

const ENDERECOS = new RegExp(ENDERECO_FONTE, "gi")

export type Pedaco =
  | { tipo: "texto"; texto: string }
  /** Literal inside: no formatting, no links. That is what "code" means. */
  | { tipo: "codigo"; texto: string }
  | { tipo: "forte"; filhos: Pedaco[] }
  | { tipo: "enfase"; filhos: Pedaco[] }
  | { tipo: "rasurado"; filhos: Pedaco[] }
  /**
   * Hidden until someone taps it. Still has children like the others: an
   * `||o **fim**||` stays bold after it is uncovered, not lose formatting as
   * punishment for being hidden.
   */
  | { tipo: "spoiler"; filhos: Pedaco[] }

/**
 * The ranges of text where a marker does not count.
 *
 * Web addresses and mentions, by the same expressions that draw them. Returned
 * as pairs of indices, not as pieces, because the caller needs to know
 * WHERE they are to jump over them while scanning the rest.
 */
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

/** The five markers. A backtick closes without attachment, see `analisar`. */
const MARKERS = ["`", "**", "*", "~~", "||"] as const
type Marker = (typeof MARKERS)[number]

/**
 * The last defence (UX-1): a body that needs more steps than this is drawn as
 * plain text. A step is one position or one search, so a body of 16 000
 * characters (the schema limit) uses at most about 80 000 of them; the budget
 * is there for the day a change makes the parser slow again.
 */
const STEP_BUDGET = 400_000

class BudgetExceeded extends Error {}

/**
 * Everything the scan asks about one position, computed once per body.
 *
 * The parser of 1.3.29 searched from each opening mark to the END of the text
 * and asked every protected zone at every step: one body of 16 000 characters
 * took two minutes (UX-1). Whether a position closes a marker does not depend
 * on where the search started (the zone, the marker and the character before
 * are all fixed), so the valid closing positions of each marker are listed once
 * and a search is a binary search in that list.
 */
class Scan {
  /** For a position inside a protected zone, where that zone ends; else 0. */
  readonly zoneEnd: Int32Array
  readonly closes: Record<Marker, number[]>
  steps = 0

  constructor(
    readonly texto: string,
    zonas: [number, number][],
    private readonly budget: number,
  ) {
    this.zoneEnd = new Int32Array(texto.length)
    // Backwards, so the FIRST zone that holds a position wins, as `find` did.
    for (let z = zonas.length - 1; z >= 0; z--) {
      const [de, ate] = zonas[z] as [number, number]
      for (let i = de; i < ate; i++) this.zoneEnd[i] = ate
    }
    this.closes = { "`": [], "**": [], "*": [], "~~": [], "||": [] }
    for (let i = 0; i < texto.length; i++) {
      if (this.zoneEnd[i] !== 0) continue
      for (const marker of MARKERS) {
        if (!texto.startsWith(marker, i)) continue
        // Attached to what comes before, or it closes nothing: `*a * b*`
        // closes at the last one, not the middle one.
        if (marker !== "`" && espaco(texto[i - 1])) continue
        this.closes[marker].push(i)
      }
    }
  }

  step(): void {
    if (++this.steps > this.budget) throw new BudgetExceeded()
  }

  /**
   * The first position at or after `desde` where `marker` closes and still fits
   * before `fim`, or -1. A marker that only opens stays literal text.
   */
  close(marker: Marker, desde: number, fim: number): number {
    this.step()
    const lista = this.closes[marker]
    let baixo = 0
    let alto = lista.length
    while (baixo < alto) {
      const meio = (baixo + alto) >>> 1
      if ((lista[meio] as number) < desde) baixo = meio + 1
      else alto = meio
    }
    const achado = lista[baixo]
    return achado !== undefined && achado + marker.length <= fim ? achado : -1
  }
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
 *
 * `stepBudget` is for tests; past it the whole body is one plain text chunk.
 */
export function analisarFormatacao(texto: string, stepBudget: number = STEP_BUDGET): Pedaco[] {
  try {
    return analisar(new Scan(texto, zonasProtegidas(texto), stepBudget), 0, texto.length)
  } catch (erro) {
    if (!(erro instanceof BudgetExceeded)) throw erro
    return texto === "" ? [] : [{ tipo: "texto", texto }]
  }
}

/** The span types, by marker. The backtick is literal and handled apart. */
const SPAN: Record<Exclude<Marker, "`">, "forte" | "enfase" | "rasurado" | "spoiler"> = {
  "**": "forte",
  "*": "enfase",
  "~~": "rasurado",
  "||": "spoiler",
}

function analisar(scan: Scan, inicio: number, fim: number): Pedaco[] {
  const { texto } = scan
  const pedacos: Pedaco[] = []
  let i = inicio

  while (i < fim) {
    scan.step()
    const zona = scan.zoneEnd[i] as number
    if (zona !== 0) {
      // Inside an address or mention: copy as-is until it ends. The
      // `RichText` transforms them afterward, and transforms them from the text.
      const ate = Math.min(zona, fim)
      acrescentarTexto(pedacos, texto.slice(i, ate))
      i = ate
      continue
    }

    // Code first: what is between backticks is literal, and literal means
    // the asterisks inside do not count either.
    // The backtick does not require attachment: a command often starts and ends
    // with space, and `` ` ls -la ` `` is something people write.
    if (texto[i] === "`") {
      const fecho = scan.close("`", i + 1, fim)
      if (fecho > i + 1) {
        pedacos.push({ tipo: "codigo", texto: texto.slice(i + 1, fecho) })
        i = fecho + 1
        continue
      }
    }

    // `**` before `*`: the other way around, bold would read as two empty
    // italics attached. Strikethrough and spoiler work the same way as
    // asterisks: two characters, one on each side, and nothing happens if they
    // don't close. A lone `~` or `|` never opens because only pairs are
    // markers, that's what saves `~/notas` and `a | b`.
    let aberto = false
    for (const marker of ["**", "*", "~~", "||"] as const) {
      if (!texto.startsWith(marker, i) || !abre(texto, i, marker)) continue
      const fecho = scan.close(marker, i + marker.length, fim)
      if (fecho > i + marker.length) {
        pedacos.push({ tipo: SPAN[marker], filhos: analisar(scan, i + marker.length, fecho) })
        i = fecho + marker.length
        aberto = true
        break
      }
    }
    if (aberto) continue

    // Nothing opened: it is a letter. A marker without a pair lands here and
    // draws as-is, which is what whoever wrote `2 * 3` expects to see.
    acrescentarTexto(pedacos, texto[i] ?? "")
    i += 1
  }

  return pedacos
}
