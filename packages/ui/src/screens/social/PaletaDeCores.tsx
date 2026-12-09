import { useEffect, useRef } from "react"
import { CORES_RICAS, type CorRica } from "@enclave/protocol"
import { strings } from "../../strings.js"

/**
 * The twelve named colours plus Default (decision 7). A list box: each
 * swatch has its name as label and tooltip, and the chosen one carries a check
 * mark, not only a ring. No hex field: a colour is a name, and each theme
 * decides its pixels (`--tinta-<name>` in `tokens.css`).
 *
 * Arrow keys move, Enter or Space chooses, Escape closes.
 */
export function PaletaDeCores({
  cor,
  onEscolher,
  onFechar,
}: {
  cor: CorRica | undefined
  onEscolher: (cor: CorRica | undefined) => void
  onFechar: () => void
}): React.JSX.Element {
  const opcoes: (CorRica | undefined)[] = [undefined, ...CORES_RICAS]
  const refs = useRef<(HTMLElement | null)[]>([])
  const inicial = Math.max(0, opcoes.indexOf(cor))
  useEffect(() => {
    refs.current[inicial]?.focus()
  }, [inicial])
  const nome = (opcao: CorRica | undefined): string => (opcao ? strings.feed.editor.cores[opcao] : strings.feed.editor.corPorOmissao)
  return (
    <div
      className="paleta-de-cores"
      role="listbox"
      aria-label={strings.feed.editor.cor}
      onKeyDown={(evento) => {
        const actual = refs.current.findIndex((el) => el === document.activeElement)
        const mover = (passo: number): void => {
          evento.preventDefault()
          refs.current[(actual + passo + opcoes.length) % opcoes.length]?.focus()
        }
        if (evento.key === "ArrowRight" || evento.key === "ArrowDown") mover(1)
        else if (evento.key === "ArrowLeft" || evento.key === "ArrowUp") mover(-1)
        else if (evento.key === "Escape") {
          evento.preventDefault()
          onFechar()
        }
      }}
    >
      {opcoes.map((opcao, indice) => {
        const escolhida = opcao === cor
        return (
          <div
            key={opcao ?? "omissao"}
            ref={(el) => {
              refs.current[indice] = el
            }}
            role="option"
            aria-selected={escolhida}
            aria-label={nome(opcao)}
            title={nome(opcao)}
            tabIndex={-1}
            className={opcao ? `paleta-opcao tinta-fundo-${opcao}` : "paleta-opcao paleta-omissao"}
            onMouseDown={(evento) => evento.preventDefault()}
            onClick={() => onEscolher(opcao)}
            onKeyDown={(evento) => {
              if (evento.key === "Enter" || evento.key === " ") {
                evento.preventDefault()
                onEscolher(opcao)
              }
            }}
          >
            <span className="paleta-amostra" aria-hidden="true">
              {escolhida && (
                <svg data-visto width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden="true">
                  <path d="M5 12.5 10 17l9-10" />
                </svg>
              )}
            </span>
            {!opcao && <span className="paleta-nome">{nome(opcao)}</span>}
          </div>
        )
      })}
    </div>
  )
}
