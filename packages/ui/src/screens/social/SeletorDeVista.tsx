import { useRef } from "react"
import { strings } from "../../strings.js"
import { VISTAS_DO_FEED, type VistaDoFeed } from "../../lib/vistaDoFeed.js"

function IconeDaVista({ vista }: { vista: VistaDoFeed }): React.JSX.Element {
  const comum = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  }
  if (vista === "foco")
    return (
      <svg {...comum}>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M10 8.8v6.4l5-3.2Z" />
      </svg>
    )
  if (vista === "grelha")
    return (
      <svg {...comum}>
        <rect x="4" y="4" width="7" height="7" rx="1.5" />
        <rect x="13" y="4" width="7" height="7" rx="1.5" />
        <rect x="4" y="13" width="7" height="7" rx="1.5" />
        <rect x="13" y="13" width="7" height="7" rx="1.5" />
      </svg>
    )
  return (
    <svg {...comum}>
      <path d="M5 7h14M5 12h14M5 17h14" />
    </svg>
  )
}

const NOMES: Record<VistaDoFeed, () => string> = {
  foco: () => strings.feed.foco,
  grelha: () => strings.feed.grelha,
  lista: () => strings.feed.lista,
}

/**
 * Focus, Grid, List: one radio group, icon plus text (never the icon alone).
 *
 * Roving tab index: Tab enters on the chosen view, arrow keys move AND choose,
 * as a native radio group does. Home and End jump to the ends.
 */
export function SeletorDeVista({ vista, onVista }: { vista: VistaDoFeed; onVista: (vista: VistaDoFeed) => void }): React.JSX.Element {
  const botoes = useRef<(HTMLButtonElement | null)[]>([])
  const escolher = (indice: number): void => {
    const total = VISTAS_DO_FEED.length
    const nova = VISTAS_DO_FEED[((indice % total) + total) % total] as VistaDoFeed
    onVista(nova)
    botoes.current[VISTAS_DO_FEED.indexOf(nova)]?.focus()
  }
  const actual = VISTAS_DO_FEED.indexOf(vista)
  return (
    <div className="seletor-de-vista" role="radiogroup" aria-label={strings.feed.vistas}>
      {VISTAS_DO_FEED.map((opcao, indice) => (
        <button
          key={opcao}
          ref={(no) => {
            botoes.current[indice] = no
          }}
          type="button"
          role="radio"
          aria-checked={opcao === vista}
          tabIndex={opcao === vista ? 0 : -1}
          className={opcao === vista ? "on" : undefined}
          onClick={() => onVista(opcao)}
          onKeyDown={(evento) => {
            if (evento.key === "ArrowRight" || evento.key === "ArrowDown") escolher(actual + 1)
            else if (evento.key === "ArrowLeft" || evento.key === "ArrowUp") escolher(actual - 1)
            else if (evento.key === "Home") escolher(0)
            else if (evento.key === "End") escolher(VISTAS_DO_FEED.length - 1)
            else return
            evento.preventDefault()
          }}
        >
          <IconeDaVista vista={opcao} />
          <span>{NOMES[opcao]()}</span>
        </button>
      ))}
    </div>
  )
}
