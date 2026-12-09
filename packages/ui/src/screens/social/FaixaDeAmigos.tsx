import { useMemo } from "react"
import { Avatar } from "../../components/Avatar.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import type { FonteDoFeed } from "./fonteDoFeed.js"

/** How far back "posted recently" reaches: a week. */
export const RECENTE_MS = 7 * 24 * 3600 * 1000
/** Inside this, the avatar carries the ring. */
export const ANEL_MS = 24 * 3600 * 1000
const MAX_NA_FAIXA = 12

/**
 * The people who posted recently, newest first, once each (mockup 1). Worked
 * out on this device from the posts it already holds: nothing is asked of the
 * server, and nothing says who looked at what.
 *
 * On the phone the first item is "Your post", which opens the composer.
 */
export function FaixaDeAmigos({
  fonte,
  onAbrir,
  onPublicar,
  agora = Date.now(),
}: {
  fonte: FonteDoFeed
  onAbrir: (post: ChatMessage) => void
  /** "Your post", first in the strip (phone). */
  onPublicar?: (() => void) | undefined
  agora?: number
}): React.JSX.Element | null {
  const recentes = useMemo(() => {
    const vistos = new Set<string>()
    const lista: ChatMessage[] = []
    for (const post of fonte.posts) {
      if (post.sender === fonte.me || vistos.has(post.sender)) continue
      if (agora - (post.payload.postedAt ?? 0) > RECENTE_MS) continue
      vistos.add(post.sender)
      lista.push(post)
      if (lista.length >= MAX_NA_FAIXA) break
    }
    return lista
  }, [fonte.posts, fonte.me, agora])
  if (recentes.length === 0 && !onPublicar) return null
  return (
    <section className="faixa-de-amigos" aria-labelledby="faixa-titulo">
      <div className="faixa-rotulo">
        <h2 id="faixa-titulo">{strings.feed.amigos}</h2>
        <span>{strings.feed.publicaramRecentemente}</span>
      </div>
      <ul className="faixa-lista" aria-label={strings.feed.amigosRecentes}>
        {onPublicar && (
          <li>
            <button type="button" className="faixa-item faixa-publicar" onClick={onPublicar}>
              <span className="faixa-mais" aria-hidden="true">
                +
              </span>
              <span className="faixa-nome">{strings.feed.aTuaPublicacao}</span>
            </button>
          </li>
        )}
        {recentes.map((post) => {
          const nome = fonte.nameFor(post.sender)
          const anel = agora - (post.payload.postedAt ?? 0) <= ANEL_MS
          return (
            <li key={post.sender}>
              <button type="button" className={anel ? "faixa-item com-anel" : "faixa-item"} aria-label={nome} title={nome} onClick={() => onAbrir(post)}>
                <span className="faixa-avatar" aria-hidden="true">
                  <Avatar profile={fonte.directory.get(post.sender)} fallback={post.sender[1] ?? "?"} endereco={post.sender} />
                </span>
                <span className="faixa-nome">{nome.split(" ")[0]}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
