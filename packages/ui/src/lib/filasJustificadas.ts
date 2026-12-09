/**
 * Justified rows: the layout of the feed Grid, of media inside a post, and of
 * the profile (media is never cropped, 08/12/2026).
 *
 * Items go in reading order into rows. Each row is scaled to one common height
 * so the items, side by side at their own ratio, fill the width exactly. The
 * last row stays at the target height and is never stretched.
 *
 * A very tall or very wide picture gets a bounded BOX (`RACIO_MIN` to
 * `RACIO_MAX`); the picture is drawn whole inside it, letterboxed on a neutral
 * surface (`encaixar`). Nothing is cropped and nothing is stretched.
 *
 * Pure: no DOM. The screen draws each item with CSS `flex: <ratio> 1 0` and
 * `aspect-ratio: <ratio>`, which gives the same widths; this function decides
 * the row breaks and is what the tests measure.
 */

/** The narrowest box: a 9:16 phone video fits exactly. */
export const RACIO_MIN = 9 / 16
/** The widest box: a 21:9 frame fits exactly; a panorama is letterboxed. */
export const RACIO_MAX = 21 / 9
/** The box of an item whose ratio is unknown. */
export const RACIO_NEUTRO = 4 / 3

export interface ItemDaFila {
  id: string
  /** Width over height of the picture itself. */
  racio: number
}

export interface ItemDisposto extends ItemDaFila {
  largura: number
  altura: number
}

export interface Fila {
  itens: ItemDisposto[]
  altura: number
  /** The last row, left at the target height instead of filling the width. */
  incompleta: boolean
}

/** The ratio of the box an item takes in a row. */
export function caixaDoItem(racio: number): number {
  if (!Number.isFinite(racio) || racio <= 0) return RACIO_NEUTRO
  return Math.min(RACIO_MAX, Math.max(RACIO_MIN, racio))
}

/** The picture drawn whole inside its box: the `object-fit: contain` size. */
export function encaixar(racio: number, largura: number, altura: number): { largura: number; altura: number } {
  const r = Number.isFinite(racio) && racio > 0 ? racio : RACIO_NEUTRO
  return largura / altura > r ? { largura: altura * r, altura } : { largura, altura: largura / r }
}

/**
 * Break items into rows for a given width, target row height and gap.
 *
 * Greedy, in order: add items while the row at the target height is narrower
 * than the width; the first item that makes it reach the width closes the row,
 * and the row is scaled down to fit exactly.
 */
export function disporFilas(itens: readonly ItemDaFila[], largura: number, alvo: number, intervalo: number): Fila[] {
  const filas: Fila[] = []
  let actual: ItemDaFila[] = []
  let soma = 0
  const fechar = (incompleta: boolean): void => {
    if (actual.length === 0) return
    const espacos = intervalo * (actual.length - 1)
    // Height that makes the row fill the width; never taller than the target for the last row.
    const justa = (largura - espacos) / soma
    const altura = incompleta ? Math.min(alvo, justa) : justa
    filas.push({
      itens: actual.map((item) => ({ ...item, altura, largura: caixaDoItem(item.racio) * altura })),
      altura,
      incompleta,
    })
    actual = []
    soma = 0
  }
  for (const item of itens) {
    actual.push(item)
    soma += caixaDoItem(item.racio)
    if (soma * alvo + intervalo * (actual.length - 1) >= largura) fechar(false)
  }
  fechar(true)
  return filas
}
