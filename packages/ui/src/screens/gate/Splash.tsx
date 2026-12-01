import { useLayoutEffect, useRef } from "react"
import { useTimeout } from "../../hooks/useTimeout.js"
import { strings } from "../../strings.js"
import { MARCA_CHEIA } from "../../marca.gen.js"
import { LADO_DA_MARCA, LINHA_DA_TARJA } from "./abertura-marcacao.js"
import { aberturaDesmontou, aberturaMontou, origemDaAbertura } from "./abertura-viva.js"
import { dicaDestaAbertura } from "./dicas.js"
import { rodarDicas } from "./rodaDasDicas.js"
import { reloadPage } from "../../lib/reloadPage.js"

/**
 * When the emergency exit appears: the "Reload" link.
 *
 * Opening and connecting takes one to two seconds on a normal device. Until
 * 21 October 2026 the splash said "This is taking a while" and showed a button
 * at eight seconds. The phrase is gone: the opening screen
 * does not apologize. Only a discreet link remains, and only after thirty
 * seconds, for an opening truly stuck (a promise that never responds).
 *
 * Reversible: changing this number is enough.
 */
export const SAIDA_DE_EMERGENCIA_MS = 30_000

/**
 * The opening screen: the mark, a spinning ring and a "Did you know?" tip.
 *
 * A tip per start (`dicas.ts`), the same on every splash of the page. It
 * replaced "Opening..." in 1.3.40: the ring already says the app is working.
 * From 1.3.42 the tips alternate every 4 s while the opening shows, with a
 * short fade (`rodaDasDicas.ts`).
 * After the app is ready the tip stays on screen 5 s longer, and a tap or a key
 * skips that wait (`abertura-viva.ts`, `DICA_EXTRA_MS`).
 *
 * The animation is pure CSS (`pele.css`, gate section): the banners of the
 * redrawn O light up top to bottom and the ring spins slowly. No JavaScript
 * runs per frame. With `prefers-reduced-motion` everything still moves, slower:
 * the ring spins and the whole mark pulses opacity.
 *
 * The same screen already comes drawn in `apps/web/index.html` (the markup
 * comes from `abertura-marcacao.ts`), and this takes its place at the same
 * point in the loop: the phase and faded exit are in `abertura-viva.ts`.
 */
export function Splash({
  saida = SAIDA_DE_EMERGENCIA_MS,
  onRecarregar = () => reloadPage("splash-button"),
}: {
  saida?: number
  onRecarregar?: () => void
} = {}): React.JSX.Element {
  const passou = useTimeout(saida)
  const raiz = useRef<HTMLDivElement>(null)
  /*
    The opening origin is read ON DRAW, not on mount: on the first draw the
    splash from `index.html` is still in the document, and it is its clock that
    the following ones inherit. When React mounts it has already removed it.
  */
  origemDaAbertura()
  useLayoutEffect(() => {
    const elemento = raiz.current
    if (!elemento) return
    aberturaMontou(elemento)
    // The tips alternate while the opening shows (1.3.42), the exit copy included.
    rodarDicas(strings.gate.dicas)
    return () => aberturaDesmontou(elemento)
  }, [])
  return (
    <div className="gate" ref={raiz}>
      <div className="abertura">
        <div className="abertura-sinal" aria-hidden="true">
          <span className="abertura-anel" />
          {/* Sized in the markup too: see `LADO_DA_MARCA`. */}
          <svg
            className="abertura-marca"
            width={LADO_DA_MARCA}
            height={LADO_DA_MARCA}
            viewBox="0 0 24 24"
            fill="currentColor"
            focusable="false"
          >
            {MARCA_CHEIA.map((d) => (
              <path key={d} d={d} style={{ "--linha": LINHA_DA_TARJA.get(d) } as React.CSSProperties} />
            ))}
          </svg>
        </div>
        <div className="abertura-dica">
          <p className="abertura-dica-titulo">{strings.gate.dicaTitulo}</p>
          <p className="abertura-texto">{strings.gate.dicas[dicaDestaAbertura(strings.gate.dicas.length)] ?? ""}</p>
        </div>
        {passou && (
          <button type="button" className="gate-link abertura-saida" onClick={onRecarregar}>
            {strings.errors.reload}
          </button>
        )}
      </div>
    </div>
  )
}
