import { useEffect, useMemo, useRef, useState } from "react"
import { useJanelaVirtual } from "../../hooks/useJanelaVirtual.js"
import { strings } from "../../strings.js"
import { CartaoDaPublicacao } from "./CartaoDaPublicacao.js"
import { chaveDaPublicacao, type AccoesDoFeed, type FonteDoFeed } from "./fonteDoFeed.js"

/** Posts drawn at first in the feed, and how many more each step adds (A-153). */
export const JANELA_DO_FEED = 30
/** From this many loaded posts on, only the cards near the screen are drawn (slice H). */
export const VIRTUAL_A_PARTIR = 60

/**
 * The List view: one card per post, newest first.
 *
 * Moved out of `Social.tsx` unchanged. A window over the feed (A-153): every
 * post of every wall was drawn at once, about 38 elements each, and each new
 * message drew them all again. The first JANELA_DO_FEED posts, and more when the
 * end comes into view or on tap.
 */
export function FeedLista({ fonte, accoes }: { fonte: FonteDoFeed; accoes: AccoesDoFeed }): React.JSX.Element {
  const shown = fonte.posts
  const [janela, setJanela] = useState(JANELA_DO_FEED)
  const fimDoFeed = useRef<HTMLButtonElement | null>(null)
  const haMais = shown.length > janela
  useEffect(() => {
    const fim = fimDoFeed.current
    if (!haMais || !fim || typeof IntersectionObserver === "undefined") return
    const vigia = new IntersectionObserver((entradas) => {
      if (entradas.some((entrada) => entrada.isIntersecting)) setJanela((actual) => actual + JANELA_DO_FEED)
    })
    vigia.observe(fim)
    return () => vigia.disconnect()
  }, [haMais, janela])

  const carregados = useMemo(() => shown.slice(0, janela), [shown, janela])
  const chaves = useMemo(() => carregados.map(chaveDaPublicacao), [carregados])
  const ativa = carregados.length > VIRTUAL_A_PARTIR
  const virtual = useJanelaVirtual(chaves, { ativa })
  const { inicio, fim, antes, depois } = virtual.janela

  return (
    <>
      {ativa ? (
        <>
          {/* A long feed: the cards near the screen, and spacers for the rest (slice H). */}
          <div ref={virtual.raiz} className="janela-espaco" style={{ height: antes }} aria-hidden="true" />
          {carregados.slice(inicio, fim).map((post) => {
            const chave = chaveDaPublicacao(post)
            return (
              <div key={chave} ref={virtual.medir(chave)} className="janela-item">
                <CartaoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
              </div>
            )
          })}
          <div className="janela-espaco" style={{ height: depois }} aria-hidden="true" />
        </>
      ) : (
        carregados.map((post) => <CartaoDaPublicacao key={chaveDaPublicacao(post)} post={post} fonte={fonte} accoes={accoes} />)
      )}
      {haMais && (
        <button ref={fimDoFeed} type="button" className="link-button" onClick={() => setJanela((actual) => actual + JANELA_DO_FEED)}>
          {strings.social.olderPosts}
        </button>
      )}
    </>
  )
}
