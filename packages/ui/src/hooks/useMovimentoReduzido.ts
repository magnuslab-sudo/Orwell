import { useSyncExternalStore } from "react"

const CONSULTA = "(prefers-reduced-motion: reduce)"

function consulta(): MediaQueryList | null {
  try {
    return typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA) : null
  } catch {
    return null
  }
}

function subscrever(aviso: () => void): () => void {
  const lista = consulta()
  lista?.addEventListener?.("change", aviso)
  return () => lista?.removeEventListener?.("change", aviso)
}

/**
 * Does this person ask for reduced motion? Followed live. Without
 * `matchMedia` (jsdom, an old engine): no.
 *
 * The rule: reduced motion makes things move more slowly, it does not
 * stop them. The one exception is a video preview, which cannot be "slower":
 * under reduced motion it waits for a tap (decision 2).
 */
export function useMovimentoReduzido(): boolean {
  return useSyncExternalStore(subscrever, () => consulta()?.matches === true, () => false)
}
