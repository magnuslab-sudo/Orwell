import { useRef } from "react"
import { formatRelative } from "../../lib/format.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { chaveDaPublicacao, type FonteDoFeed } from "./fonteDoFeed.js"
import { inicioDaPublicacao, miniaturaDaPublicacao, videoDaPublicacao } from "./tipoDaPublicacao.js"

/** How many posts the filmstrip shows after the selected one. */
export const PROXIMAS_MAX = 8

/**
 * "Next from friends": the posts after the selected one, as a filmstrip.
 *
 * Only what is already on the device: a stored poster or inline image, never a
 * request. The picture keeps its own shape (contain on a neutral surface): the
 * the rule is that media is never cropped outside avatars.
 *
 * Arrow keys move between items; Enter or a click selects. Selecting never
 * starts a video.
 */
export function ProximasDosAmigos({
  fonte,
  depoisDe,
  onSelecionar,
}: {
  fonte: FonteDoFeed
  /** The selected post. The strip starts after it. */
  depoisDe: ChatMessage | undefined
  onSelecionar: (post: ChatMessage) => void
}): React.JSX.Element | null {
  const botoes = useRef<(HTMLButtonElement | null)[]>([])
  const indice = depoisDe ? fonte.posts.indexOf(depoisDe) : -1
  const proximas = fonte.posts.slice(indice + 1, indice + 1 + PROXIMAS_MAX)
  if (proximas.length === 0) return null
  const titulo = fonte.tipo === "sala" ? strings.feed.proximasDaSala : strings.feed.proximasDosAmigos
  return (
    <section className="proximas" aria-labelledby="proximas-titulo">
      <h2 id="proximas-titulo" className="proximas-titulo">
        {titulo}
      </h2>
      <ul className="proximas-lista" aria-label={titulo}>
        {proximas.map((post, i) => {
          const nome = fonte.nameFor(post.sender)
          const inicio = inicioDaPublicacao(post.payload, 60)
          const mini = miniaturaDaPublicacao(post.payload)
          return (
            <li key={chaveDaPublicacao(post)}>
              <button
                ref={(no) => {
                  botoes.current[i] = no
                }}
                type="button"
                className="proxima"
                aria-label={strings.feed.abrir(nome, inicio)}
                onClick={() => onSelecionar(post)}
                onKeyDown={(evento) => {
                  const passo = evento.key === "ArrowRight" ? 1 : evento.key === "ArrowLeft" ? -1 : 0
                  if (!passo) return
                  evento.preventDefault()
                  botoes.current[(i + passo + proximas.length) % proximas.length]?.focus()
                }}
              >
                {mini && (
                  <span className="proxima-mini">
                    <img src={mini} alt="" decoding="async" />
                    {videoDaPublicacao(post.payload) && <span className="proxima-video" aria-hidden="true" />}
                  </span>
                )}
                <span className="proxima-texto" aria-hidden="true">
                  <span className="proxima-quem">
                    <bdi>{nome}</bdi> <time>{formatRelative(post.payload.postedAt)}</time>
                  </span>
                  <span className="proxima-inicio">{inicio}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
