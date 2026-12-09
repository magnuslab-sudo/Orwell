import type { FichaDeReaccao } from "@enclave/client-core"
import { strings } from "../../strings.js"

/** How many reaction icons the summary shows (decision 4: the top three). */
export const ICONES_NO_RESUMO = 3

/**
 * The reactions on a post or comment, summed up: the three most used icons and
 * the total of people. Counted on this device from the messages it holds, like
 * every number in the feed.
 */
export function ResumoDeReaccoes({ reaccoes }: { reaccoes: readonly FichaDeReaccao[] }): React.JSX.Element | null {
  const total = reaccoes.reduce((n, ficha) => n + ficha.quem.length, 0)
  if (total === 0) return null
  const topo = [...reaccoes].sort((a, b) => b.quem.length - a.quem.length).slice(0, ICONES_NO_RESUMO)
  return (
    <span className="resumo-de-reaccoes" role="img" aria-label={strings.feed.reaccoesTotal(total)}>
      <span className="reaccao-icones" aria-hidden="true">
        {topo.map((ficha) => (
          <span key={ficha.emoji} className="reaccao-icone">
            {ficha.emoji}
          </span>
        ))}
      </span>
      <span className="reaccao-total" aria-hidden="true">
        {total}
      </span>
    </span>
  )
}
