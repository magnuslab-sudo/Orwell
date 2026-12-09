import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

/**
 * The virtual window of a long list (feed slice H): only the items near the
 * screen are drawn, and two spacers keep the scroll height, so a feed of
 * hundreds of posts costs the DOM of a few screens.
 *
 * Heights are measured as items draw (`ResizeObserver`); an item not yet
 * drawn counts at the estimate. `content-visibility` (`vistasDoFeed.css`)
 * stays as the first step for lists under the threshold.
 */
export interface Janela {
  /** The first item drawn. */
  inicio: number
  /** One past the last item drawn. */
  fim: number
  /** The spacer above, in px. */
  antes: number
  /** The spacer below, in px. */
  depois: number
}

/**
 * The window for a scroll position. `topo` is how far the list's top is above
 * the top of the screen (px); `folga` is drawn on both sides of the screen.
 * Pure: the hook below feeds it from the DOM.
 */
export function calcularJanela(
  alturas: readonly (number | undefined)[],
  estimativa: number,
  topo: number,
  alturaDoEcra: number,
  folga: number,
): Janela {
  const n = alturas.length
  if (n === 0) return { inicio: 0, fim: 0, antes: 0, depois: 0 }
  const altura = (i: number): number => alturas[i] ?? estimativa
  const de = Math.max(0, topo - folga)
  const ate = Math.max(0, topo) + alturaDoEcra + folga
  let y = 0
  let inicio = 0
  while (inicio < n - 1 && y + altura(inicio) <= de) {
    y += altura(inicio)
    inicio++
  }
  const antes = y
  let fim = inicio
  while (fim < n && y < ate) {
    y += altura(fim)
    fim++
  }
  if (fim === inicio) {
    y += altura(fim)
    fim++
  }
  let depois = 0
  for (let i = fim; i < n; i++) depois += altura(i)
  return { inicio, fim, antes, depois }
}

/** The nearest ancestor that scrolls, or the document. */
function rolador(no: HTMLElement | null): HTMLElement | null {
  for (let pai = no?.parentElement ?? null; pai; pai = pai.parentElement) {
    const { overflowY } = getComputedStyle(pai)
    if (overflowY === "auto" || overflowY === "scroll") return pai
  }
  return null
}

/**
 * The window over `n` items, keyed by `chaves` so measured heights follow the
 * items when the list changes. `ativa` false: everything is drawn (short lists,
 * tests without layout). `raiz` goes on the top spacer, which is always drawn:
 * its place on the page says how far the list has scrolled.
 */
export function useJanelaVirtual(
  chaves: readonly string[],
  { estimativa = 520, folga = 1200, ativa = true }: { estimativa?: number; folga?: number; ativa?: boolean } = {},
): { janela: Janela; raiz: React.RefObject<HTMLDivElement | null>; medir: (chave: string) => (no: HTMLElement | null) => void } {
  const raiz = useRef<HTMLDivElement | null>(null)
  const alturas = useRef(new Map<string, number>())
  const observados = useRef(new Map<string, HTMLElement>())
  const [versao, setVersao] = useState(0)
  const [posicao, setPosicao] = useState({ topo: 0, ecra: typeof window === "undefined" ? 800 : window.innerHeight, intervalo: 0 })

  const ler = useCallback((): void => {
    const no = raiz.current
    if (!no) return
    const caixa = no.getBoundingClientRect()
    const pai = rolador(no)
    const topoDoEcra = pai ? pai.getBoundingClientRect().top : 0
    const ecra = pai ? pai.clientHeight : window.innerHeight
    // The list's own gap sits between the items, spacers included: it counts in each height.
    const intervalo = Number.parseFloat(no.parentElement ? getComputedStyle(no.parentElement).rowGap : "") || 0
    setPosicao((actual) => {
      const topo = Math.round(topoDoEcra - caixa.top)
      return actual.topo === topo && actual.ecra === ecra && actual.intervalo === intervalo ? actual : { topo, ecra, intervalo }
    })
  }, [])

  useLayoutEffect(() => {
    if (!ativa) return
    ler()
    const pai = rolador(raiz.current)
    const alvo: HTMLElement | Window = pai ?? window
    alvo.addEventListener("scroll", ler, { passive: true })
    window.addEventListener("resize", ler)
    return () => {
      alvo.removeEventListener("scroll", ler)
      window.removeEventListener("resize", ler)
    }
  }, [ativa, ler])

  const vigia = useRef<ResizeObserver | null>(null)
  useEffect(() => {
    if (!ativa || typeof ResizeObserver === "undefined") return
    vigia.current = new ResizeObserver((entradas) => {
      let mudou = false
      for (const entrada of entradas) {
        const chave = (entrada.target as HTMLElement).dataset.janela
        if (!chave) continue
        const altura = Math.round(entrada.borderBoxSize?.[0]?.blockSize ?? entrada.contentRect.height)
        if (alturas.current.get(chave) !== altura) {
          alturas.current.set(chave, altura)
          mudou = true
        }
      }
      if (mudou) setVersao((v) => v + 1)
    })
    for (const no of observados.current.values()) vigia.current.observe(no)
    return () => vigia.current?.disconnect()
  }, [ativa])

  const medir = useCallback(
    (chave: string) =>
      (no: HTMLElement | null): void => {
        const antes = observados.current.get(chave)
        if (antes && antes !== no) vigia.current?.unobserve(antes)
        if (!no) {
          observados.current.delete(chave)
          return
        }
        no.dataset.janela = chave
        observados.current.set(chave, no)
        vigia.current?.observe(no)
      },
    [],
  )

  void versao
  const g = posicao.intervalo
  const bruta = ativa
    ? calcularJanela(
        chaves.map((chave) => {
          const altura = alturas.current.get(chave)
          return altura === undefined ? undefined : altura + g
        }),
        estimativa + g,
        posicao.topo,
        posicao.ecra,
        folga,
      )
    : { inicio: 0, fim: chaves.length, antes: 0, depois: 0 }
  // Each spacer brings its own gap.
  const janela = { ...bruta, antes: Math.max(0, bruta.antes - g), depois: Math.max(0, bruta.depois - g) }
  return { janela, raiz, medir }
}
