/**
 * "Did you know?": which tip the opening shows on this start.
 *
 * A tip per start, in a random order that goes through every tip before any
 * comes back: a shuffle bag per device. From 1.3.42 the tips also alternate
 * while the opening is on screen, from the same bag (`avancarDica`,
 * `rodaDasDicas.ts`). The bag is shuffled, one tip leaves per
 * start, and an empty bag is shuffled again. Across a reshuffle the first tip of
 * the new bag is never the one just shown, so no tip shows twice in a row.
 *
 * The bag lives in `localStorage`. When storage fails (private window, storage
 * off), the pick is plain random.
 *
 * The tips themselves are the catalog arrays (`gate.dicas` in `linguas/en.ts`
 * and `linguas/pt.ts`); this module knows only how many there are. Adding a tip
 * is one line in each catalog. A bag made for a different number of tips is
 * thrown away and shuffled again.
 *
 * This module imports nothing: `apps/web/src/lingua-cedo.ts` runs it before the
 * first frame, so the tip in `index.html` is the one React draws next.
 */

/** Where the bag lives on this device. */
export const CHAVE_DAS_DICAS = "orwell.dicas"

/** Where the tip of this start is written on the page: `<html data-dica="3">`. */
const ATRIBUTO = "dica"

interface Saco {
  /** How many tips the bag was made for. */
  total: number
  /** The tips still to show, in order. */
  saco: number[]
  /** The last tip shown, or -1. */
  ultima: number
}

/** A Fisher-Yates shuffle of 0..total-1. */
function baralhar(total: number, aleatorio: () => number): number[] {
  const ordem = Array.from({ length: total }, (_, i) => i)
  for (let i = total - 1; i > 0; i -= 1) {
    const j = Math.floor(aleatorio() * (i + 1))
    ;[ordem[i], ordem[j]] = [ordem[j]!, ordem[i]!]
  }
  return ordem
}

function lerSaco(guardado: string | null, total: number): Saco | null {
  if (!guardado) return null
  try {
    const lido = JSON.parse(guardado) as Partial<Saco>
    if (lido.total !== total || !Array.isArray(lido.saco)) return null
    const saco = lido.saco.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < total)
    const ultima = Number.isInteger(lido.ultima) ? (lido.ultima as number) : -1
    return { total, saco, ultima }
  } catch {
    return null
  }
}

function ultimaDe(guardado: string | null): number {
  try {
    const ultima = guardado ? (JSON.parse(guardado) as Partial<Saco>).ultima : undefined
    return Number.isInteger(ultima) ? (ultima as number) : -1
  } catch {
    return -1
  }
}

/**
 * The next tip, from the bag in `armazem`. Pure apart from `armazem`: the tests
 * drive it with a map and a fixed random source.
 */
export function proximaDica(
  total: number,
  armazem: Pick<Storage, "getItem" | "setItem"> | null,
  aleatorio: () => number = Math.random,
): number {
  if (total <= 0) return -1
  if (!armazem) return Math.floor(aleatorio() * total)
  try {
    const cru = armazem.getItem(CHAVE_DAS_DICAS)
    const guardado = lerSaco(cru, total)
    // The last tip counts even when the list grew and the bag is thrown away.
    const ultima = guardado?.ultima ?? ultimaDe(cru)
    let saco = guardado?.saco ?? []
    if (saco.length === 0) {
      saco = baralhar(total, aleatorio)
      // Never the same tip twice in a row, also across a reshuffle.
      if (total > 1 && saco[0] === ultima) [saco[0], saco[1]] = [saco[1]!, saco[0]!]
    }
    const dica = saco[0]!
    armazem.setItem(CHAVE_DAS_DICAS, JSON.stringify({ total, saco: saco.slice(1), ultima: dica } satisfies Saco))
    return dica
  } catch {
    return Math.floor(aleatorio() * total)
  }
}

function armazemDoBrowser(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

/**
 * The tip of THIS start, the same for every splash on the page.
 *
 * The first reader picks it and writes it on `<html data-dica>`: on the web
 * that is `lingua-cedo.ts`, before the body; in the desktop app it is the first
 * `Splash`. Every later reader takes it from there.
 */
export function dicaDestaAbertura(total: number): number {
  const raiz = typeof document === "undefined" ? null : document.documentElement
  const escrita = raiz?.dataset[ATRIBUTO]
  const lida = escrita === undefined ? Number.NaN : Number(escrita)
  if (Number.isInteger(lida) && lida >= 0 && lida < total) return lida
  const dica = proximaDica(total, armazemDoBrowser())
  if (raiz && dica >= 0) raiz.dataset[ATRIBUTO] = String(dica)
  return dica
}

/**
 * The next tip of this page (1.3.42): from the same bag, written on
 * `<html data-dica>` so every splash drawn after shows it. The tips alternate
 * while the opening is on screen (`rodaDasDicas.ts`).
 */
export function avancarDica(total: number): number {
  const dica = proximaDica(total, armazemDoBrowser())
  const raiz = typeof document === "undefined" ? null : document.documentElement
  if (raiz && dica >= 0) raiz.dataset[ATRIBUTO] = String(dica)
  return dica
}
