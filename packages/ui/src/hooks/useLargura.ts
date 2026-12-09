import { useCallback, useEffect, useState } from "react"

/**
 * The content width of an element, followed with `ResizeObserver`.
 *
 * Where there is no observer (jsdom, an old engine) the answer stays at
 * `inicial`: a layout that needs the width still draws, at a sensible size.
 */
export function useLargura(inicial: number): [(no: HTMLElement | null) => void, number] {
  const [no, setNo] = useState<HTMLElement | null>(null)
  const [largura, setLargura] = useState(inicial)
  useEffect(() => {
    if (!no || typeof ResizeObserver === "undefined") return
    const vigia = new ResizeObserver((entradas) => {
      const medida = entradas[0]?.contentRect.width
      if (medida && medida > 0) setLargura((actual) => (Math.abs(actual - medida) < 0.5 ? actual : medida))
    })
    vigia.observe(no)
    return () => vigia.disconnect()
  }, [no])
  const ref = useCallback((el: HTMLElement | null) => setNo(el), [])
  return [ref, largura]
}
