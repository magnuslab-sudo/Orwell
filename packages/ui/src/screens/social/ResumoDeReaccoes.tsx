import type { FichaDeReaccao } from "@enclave/client-core"
import { strings } from "../../strings.js"

/** "❤️" and "❤" are one reaction: the variation selector may be missing. */
const semVariante = (emoji: string): string => emoji.replace("\uFE0F", "")

/** How many reaction icons the summary shows (decision 4: the top three). */
export const ICONES_NO_RESUMO = 3

/**
 * The reactions on a post or comment, summed up: the three most used icons and
 * the total of people. Counted on this device from the messages it holds, like
 * every number in the feed.
 *
 * Next to the react button (`aoLadoDoBotao`) it shows only the OTHER reactions
 * (1.4.20): the button already has the total and one icon, this account's or the
 * thumb, and both came twice. The total stays in the label, for screen readers.
 */
export function ResumoDeReaccoes({
  reaccoes,
  aoLadoDoBotao,
}: {
  reaccoes: readonly FichaDeReaccao[]
  /** The summary has the react button beside it, with this account's reaction on it (or none). */
  aoLadoDoBotao?: { minha: string | null }
}): React.JSX.Element | null {
  const total = reaccoes.reduce((n, ficha) => n + ficha.quem.length, 0)
  if (total === 0) return null
  const noBotao = aoLadoDoBotao ? semVariante(aoLadoDoBotao.minha ?? "👍") : null
  const topo = reaccoes
    .filter((ficha) => semVariante(ficha.emoji) !== noBotao)
    .sort((a, b) => b.quem.length - a.quem.length).slice(0, ICONES_NO_RESUMO)
  return (
    <span className={topo.length > 0 ? "resumo-de-reaccoes" : "sr-only"} role="img" aria-label={strings.feed.reaccoesTotal(total)}>
      <span className="reaccao-icones" aria-hidden="true">
        {topo.map((ficha) => (
          <span key={ficha.emoji} className="reaccao-icone">
            {ficha.emoji}
          </span>
        ))}
      </span>
      {!aoLadoDoBotao && (
        <span className="reaccao-total" aria-hidden="true">
          {total}
        </span>
      )}
    </span>
  )
}
