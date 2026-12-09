import { useId, useState } from "react"
import { Modal } from "../../components/Modal.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { useMovimentoReduzido } from "../../hooks/useMovimentoReduzido.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { NO_ENGAGEMENT } from "./engagement.js"
import { CabecalhoDaPublicacao, CorpoDaPublicacao } from "./CartaoDaPublicacao.js"
import { ConversaDaPublicacao } from "./ConversaDaPublicacao.js"
import { chaveDaPublicacao, type AccoesDoFeed, type FonteDoFeed } from "./fonteDoFeed.js"
import { JANELA_DO_FEED } from "./FeedLista.js"
import { inicioDaPublicacao, tipoDaPublicacao } from "./tipoDaPublicacao.js"
import { BotaoDeReaccao } from "./BotaoDeReaccao.js"

/** How many comments a phone card shows as chips. */
const FICHAS_DE_COMENTARIO = 2

function IconeDeComentarios(): React.JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  )
}

/**
 * The phone layout of the feed (mockup 4-telemovel): full-width cards, media
 * edge to edge and whole (never cropped), the actions in a column on the right
 * edge of media cards and in a row under text cards, the two latest comments
 * as chips, and the conversation in a bottom sheet.
 *
 * Bookmark and share from the mockup do not exist (decision 5); the tab
 * bar in the mockup is the app's own navigation, not the feed's.
 */
export function FeedTelemovel({ fonte, accoes }: { fonte: FonteDoFeed; accoes: AccoesDoFeed }): React.JSX.Element {
  const [janela, setJanela] = useState(JANELA_DO_FEED)
  const [conversa, setConversa] = useState<ChatMessage | null>(null)
  const idDaFolha = useId()
  const { prefs } = usePrefs()
  const previsao = { ligada: prefs.previsaoDeVideo, movimentoReduzido: useMovimentoReduzido() }
  return (
    <div className="feed-telemovel">
      {fonte.posts.slice(0, janela).map((post) => {
        const envolvimento = fonte.engagement.get(post.payload.id ?? "") ?? NO_ENGAGEMENT
        const tipo = tipoDaPublicacao(post.payload)
        const comMidia = tipo === "foto" || tipo === "video"
        const ultimos = [...envolvimento.comments].sort((a, b) => a.postedAt - b.postedAt).slice(-FICHAS_DE_COMENTARIO)
        const accoesDoCartao = (
          <div className={comMidia ? "cartao-accoes coluna" : "cartao-accoes linha"}>
            <BotaoDeReaccao
              minha={envolvimento.minha}
              total={envolvimento.reaccoes.reduce((n, f) => n + f.quem.length, 0)}
              onEscolher={(emoji) => accoes.reagir(post, emoji)}
            />
            <button
              type="button"
              className="cartao-accao"
              aria-label={strings.feed.comentarios(envolvimento.comments.length)}
              onClick={() => setConversa(post)}
            >
              <IconeDeComentarios />
              <span className="cartao-contagem" aria-hidden="true">
                {envolvimento.comments.length}
              </span>
            </button>
          </div>
        )
        return (
          <article
            key={chaveDaPublicacao(post)}
            data-cartao={chaveDaPublicacao(post)}
            className={`card post cartao-telemovel tipo-${tipo}`}
            aria-label={strings.feed.abrir(fonte.nameFor(post.sender), inicioDaPublicacao(post.payload))}
          >
            <CabecalhoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
            <div className="cartao-corpo">
              <CorpoDaPublicacao post={post} fonte={fonte} accoes={accoes} previsao={previsao} />
              {comMidia && accoesDoCartao}
            </div>
            {!comMidia && accoesDoCartao}
            {ultimos.length > 0 && (
              <ul className="cartao-fichas">
                {ultimos.map((comentario) => (
                  <li key={comentario.id}>
                    <button type="button" className="cartao-ficha" onClick={() => setConversa(post)}>
                      <strong>{fonte.nameFor(comentario.sender).split(" ")[0]}:</strong> {comentario.body}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </article>
        )
      })}
      {fonte.posts.length > janela && (
        <button type="button" className="link-button" onClick={() => setJanela((n) => n + JANELA_DO_FEED)}>
          {strings.social.olderPosts}
        </button>
      )}
      {conversa && (
        <Modal className="sheet folha-da-conversa" labelledBy={idDaFolha} onClose={() => setConversa(null)}>
          <h2 id={idDaFolha} className="visually-hidden">
            {strings.feed.conversaSobre(fonte.nameFor(conversa.sender))}
          </h2>
          <ConversaDaPublicacao post={conversa} fonte={fonte} accoes={accoes} />
        </Modal>
      )}
    </div>
  )
}
