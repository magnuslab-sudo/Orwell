import { useRef, useState } from "react"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { NO_ENGAGEMENT } from "./engagement.js"
import { CabecalhoDaPublicacao, CorpoDaPublicacao } from "./CartaoDaPublicacao.js"
import { ConversaDaPublicacao } from "./ConversaDaPublicacao.js"
import { chaveDaPublicacao, type AccoesDoFeed, type FonteDoFeed } from "./fonteDoFeed.js"
import { ProximasDosAmigos } from "./ProximasDosAmigos.js"
import { BotaoDeReaccao } from "./BotaoDeReaccao.js"
import { ResumoDeReaccoes } from "./ResumoDeReaccoes.js"
import { inicioDaPublicacao, textoDaPublicacao, TEXTO_CURTO_MAX } from "./tipoDaPublicacao.js"

/**
 * The selected post, shared by the views (a Grid tile opens it in Focus).
 *
 * Kept by key. Newest by default. When the selected post leaves the source
 * (deleted, filtered out), the post that took its place in the order is
 * selected: the next one, or the last one if it was the oldest.
 */
export function useSelecionada(posts: ChatMessage[]): {
  selecionada: ChatMessage | undefined
  selecionar: (post: ChatMessage) => void
} {
  const [chave, setChave] = useState<string | null>(null)
  const ultimoIndice = useRef(0)
  let selecionada: ChatMessage | undefined
  if (chave !== null) {
    const indice = posts.findIndex((post) => chaveDaPublicacao(post) === chave)
    if (indice >= 0) {
      selecionada = posts[indice]
      ultimoIndice.current = indice
    } else {
      selecionada = posts[Math.min(ultimoIndice.current, posts.length - 1)]
    }
  } else {
    selecionada = posts[0]
  }
  return {
    selecionada,
    selecionar: (post) => {
      ultimoIndice.current = Math.max(0, posts.indexOf(post))
      setChave(chaveDaPublicacao(post))
    },
  }
}

/**
 * Focus + conversation: one post large on the left, its conversation on the
 * right, and "Next from friends" under the post (mockup 2-foco-conversa).
 *
 * The media keeps its own shape and is shown whole (never cropped). A
 * short caption without formatting is drawn large; a long one at reading size.
 */
export function FeedFoco({
  fonte,
  accoes,
  selecionada,
  onSelecionar,
}: {
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
  selecionada: ChatMessage | undefined
  onSelecionar: (post: ChatMessage) => void
}): React.JSX.Element | null {
  if (!selecionada) return null
  const post = selecionada
  const envolvimento = fonte.engagement.get(post.payload.id ?? "") ?? NO_ENGAGEMENT
  const curta = !post.payload.title && textoDaPublicacao(post.payload).length <= TEXTO_CURTO_MAX
  return (
    <div className="feed-foco">
      <div className="foco-coluna">
        <article
          key={chaveDaPublicacao(post)}
          className={curta ? "card post foco-publicacao legenda-grande" : "card post foco-publicacao"}
          aria-label={strings.feed.abrir(fonte.nameFor(post.sender), inicioDaPublicacao(post.payload))}
        >
          <CabecalhoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
          <CorpoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
          {!fonte.semInteracoes && (
            <div className="foco-accoes">
              <BotaoDeReaccao
                minha={envolvimento.minha}
                total={envolvimento.reaccoes.reduce((n, f) => n + f.quem.length, 0)}
                onEscolher={(emoji) => accoes.reagir(post, emoji)}
              />
              <ResumoDeReaccoes reaccoes={envolvimento.reaccoes} aoLadoDoBotao={{ minha: envolvimento.minha }} />
              <span className="foco-comentarios">{strings.feed.comentarios(envolvimento.comments.length)}</span>
            </div>
          )}
        </article>
        <ProximasDosAmigos fonte={fonte} depoisDe={post} onSelecionar={onSelecionar} />
      </div>
      {!fonte.semInteracoes && <ConversaDaPublicacao key={chaveDaPublicacao(post)} post={post} fonte={fonte} accoes={accoes} />}
    </div>
  )
}
