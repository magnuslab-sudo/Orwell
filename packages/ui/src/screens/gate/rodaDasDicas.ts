import { avancarDica } from "./dicas.js"

/**
 * The tips alternate while the opening is on screen (1.3.42).
 *
 * One tip every `ROTACAO_MS`, from the same per-device bag (`avancarDica`), so
 * a tip never shows twice in a row. The change is a short fade with a small
 * rise (`abertura-dica-troca` in `pele.css`); the text swaps at the middle,
 * when it cannot be seen. With reduced motion the tips still change: the fade
 * is slower and has no rise (motion slows down, it never stops).
 *
 * It works on every `.abertura-texto` in the document: the splash React draws,
 * the exit copy that stays for the tip hold (`abertura-viva.ts`), and the
 * splash of `index.html`, whose tips are spans shown by `<html data-dica>`.
 * One timer per page; it stops when no tip is on screen. No work per frame.
 */

/** How long one tip stays. */
export const ROTACAO_MS = 4000
/** The change: out and in. */
export const TROCA_MS = 500
/** The change with reduced motion: the same, slower. */
export const TROCA_REDUZIDA_MS = 900

const CLASSE = "abertura-dica-troca"

let relogio: ReturnType<typeof setInterval> | null = null
let textos: readonly string[] = []

function movimentoReduzido(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
}

function textosNoEcra(): HTMLElement[] {
  return typeof document === "undefined" ? [] : [...document.querySelectorAll<HTMLElement>(".abertura-texto")]
}

/** Put tip `dica` in one element: its own text node (React's, kept), or the `index.html` spans through `data-dica`. */
function escrever(elemento: HTMLElement, texto: string): void {
  const filhos = [...elemento.childNodes]
  // The `index.html` splash: one span per tip and language, shown by `<html data-dica>`.
  if (filhos.some((n) => n.nodeType === 1)) return
  // The node React holds is changed in place: a new node would leave React updating a detached one.
  const no = filhos.find((n) => n.nodeType === 3)
  if (no) no.nodeValue = texto
  else elemento.textContent = texto
}

function trocar(): void {
  const elementos = textosNoEcra()
  if (elementos.length === 0) {
    pararDicas()
    return
  }
  const duracao = movimentoReduzido() ? TROCA_REDUZIDA_MS : TROCA_MS
  for (const elemento of elementos) {
    elemento.style.setProperty("--dica-troca", `${duracao}ms`)
    elemento.classList.remove(CLASSE)
    // Restart the animation on an element that changed before.
    void elemento.offsetWidth
    elemento.classList.add(CLASSE)
  }
  setTimeout(() => {
    const dica = avancarDica(textos.length)
    const texto = textos[dica] ?? ""
    for (const elemento of textosNoEcra()) escrever(elemento, texto)
  }, duracao / 2)
  setTimeout(() => {
    for (const elemento of textosNoEcra()) elemento.classList.remove(CLASSE)
  }, duracao)
}

/** Start the alternation, once per page. `dicas`: the catalog of the page's language. */
export function rodarDicas(dicas: readonly string[]): void {
  textos = dicas
  if (relogio !== null || dicas.length < 2) return
  relogio = setInterval(trocar, ROTACAO_MS)
}

/** Stop it (no tip on screen; tests). */
export function pararDicas(): void {
  if (relogio !== null) clearInterval(relogio)
  relogio = null
}
