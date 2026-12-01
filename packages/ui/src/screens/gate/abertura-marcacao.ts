import { MARCA_CHEIA } from "../../marca.gen.js"

/**
 * The opening in data and in HTML, without React and without the DOM.
 *
 * Two draw the same screen: the `Splash` (React) and `apps/web/index.html`, which brings it already written for the first draw to come out with the mark, the ring and the text, without waiting for the two megabytes of the bundle. The `apps/web/abertura-no-html.ts` plugin writes the HTML at build time with this function; `Splash.test.tsx` ties the two markups to each other, character by character. If they diverged, swapping the HTML for React would be a jump.
 *
 * This module only imports `marca.gen.ts`, and must stay that way: it runs inside the Vite config, in Node.
 */

/**
 * Which line of the O each banner is on, from top (0) to bottom.
 *
 * Banners light up line by line, and the two halves of a line light up together. The line comes from the height of each path (the `y` of the first `M`), not from the order in the file: the generator can reorder without breaking the animation.
 */
export const LINHA_DA_TARJA: ReadonlyMap<string, number> = (() => {
  const alturaDe = (d: string): number => Number(/^M[\d.-]+[ ,]([\d.-]+)/.exec(d)?.[1] ?? 0)
  const alturas = [...new Set(MARCA_CHEIA.map(alturaDe))].sort((a, b) => a - b)
  return new Map(MARCA_CHEIA.map((d) => [d, alturas.indexOf(alturaDe(d))]))
})()

/** The opening tip on one screen: the "Did you know?" heading and one tip. */
export interface DicaDaAbertura {
  readonly titulo: string
  readonly texto: string
}

/**
 * The heading and ALL the tips in one language, for the HTML that does not yet
 * know the language or the tip. `lingua-cedo.ts` picks both before the body
 * (`<html lang data-dica>`), and the sheet shows the one pair that matches.
 */
export interface DicasNaLingua {
  readonly lingua: string
  readonly titulo: string
  readonly dicas: readonly string[]
}

/**
 * The exact markup that `Splash` draws, minus the emergency exit.
 *
 * With one tip, it is character by character `renderToStaticMarkup(<Splash />)`. With all of them (the `index.html`, which is written before we know the language or the tip), each goes in a `<span lang data-dica>`, and the stylesheet that the plugin writes hides the ones that are not on the page. The `lingua-cedo.ts` marks `<html lang data-dica>` before the browser reaches the `<body>`, so the first draw already shows the right tip.
 */
/**
 * The mark's side in px, written on the `<svg>` itself: half of `--abertura-lado`
 * (`tokens.css`), which is the size the sheet gives it. It matters only before the
 * sheet applies (the dev server paints the HTML first); `Splash.test.tsx` keeps
 * the two equal.
 */
export const LADO_DA_MARCA = 56

export function aberturaEmHtml(dica: DicaDaAbertura | readonly DicasNaLingua[]): string {
  const tarjas = MARCA_CHEIA.map((d) => `<path d="${escapar(d)}" style="--linha:${LINHA_DA_TARJA.get(d) ?? 0}"></path>`).join("")
  const umaSo = !Array.isArray(dica)
  const titulo = umaSo
    ? escapar((dica as DicaDaAbertura).titulo)
    : (dica as readonly DicasNaLingua[]).map((d) => `<span lang="${escapar(d.lingua)}">${escapar(d.titulo)}</span>`).join("")
  const texto = umaSo
    ? escapar((dica as DicaDaAbertura).texto)
    : (dica as readonly DicasNaLingua[])
        .flatMap((d) => d.dicas.map((t, i) => `<span lang="${escapar(d.lingua)}" data-dica="${i}">${escapar(t)}</span>`))
        .join("")
  return (
    '<div class="gate"><div class="abertura">' +
    '<div class="abertura-sinal" aria-hidden="true">' +
    '<span class="abertura-anel"></span>' +
    // The size in the markup, not only in the sheet: on the dev server the sheet
    // arrives from JavaScript after the first paint, and an SVG with no size
    // fills the window (seven black bars). The sheet's width wins once it loads.
    `<svg class="abertura-marca" width="${LADO_DA_MARCA}" height="${LADO_DA_MARCA}" viewBox="0 0 24 24" fill="currentColor" focusable="false">${tarjas}</svg>` +
    "</div>" +
    `<div class="abertura-dica"><p class="abertura-dica-titulo">${titulo}</p><p class="abertura-texto">${texto}</p></div>` +
    "</div></div>"
  )
}

/**
 * The sheet that shows, of all the spans in `index.html`, only the heading of the
 * page language and the tip `<html data-dica>` names. `total` is the number of
 * tips per language.
 */
export function folhaDasLinguas(linguas: readonly string[], total: number): string {
  const titulos = linguas.map((l) => `html[lang="${l}"] .abertura-dica-titulo>[lang="${l}"]`)
  const dicas = linguas.flatMap((l) =>
    Array.from({ length: total }, (_, i) => `html[lang="${l}"][data-dica="${i}"] .abertura-texto>[lang="${l}"][data-dica="${i}"]`),
  )
  return `.abertura-dica-titulo>[lang],.abertura-texto>[lang]{display:none}${[...titulos, ...dicas].join(",")}{display:inline}`
}

function escapar(texto: string): string {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}
