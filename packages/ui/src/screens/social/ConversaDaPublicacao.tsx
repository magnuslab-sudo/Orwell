import { useMemo, useRef, useState } from "react"
import { Avatar } from "../../components/Avatar.js"
import { NomeDePessoa } from "../../components/NomeDePessoa.js"
import { RichText } from "../../components/RichText.js"
import { useAtalhosDeFormatacao } from "../../hooks/useAtalhosDeFormatacao.js"
import { EnviarIcon, LockIcon } from "../../icons.js"
import { formatRelative, formatStamp } from "../../lib/format.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { NO_ENGAGEMENT, type PostComment } from "./engagement.js"
import { BotaoDeReaccao } from "./BotaoDeReaccao.js"
import { ResumoDeReaccoes } from "./ResumoDeReaccoes.js"
import type { AccoesDoFeed, FonteDoFeed } from "./fonteDoFeed.js"

/** The protocol limit of a comment body. */
const COMENTARIO_MAX = 2200

/**
 * The conversation about one post, beside it in the Focus view.
 *
 * The header says exactly who can read it: the people in the author's feed
 * group (or, in a community room, the people who can see the room). Never
 * "mutual friends": that is not what the group is.
 */
/** One comment: who, when, the words, its reactions, React and Reply. */
function ItemDaConversa({
  entrada,
  post,
  fonte,
  accoes,
  onResponder,
  children,
}: {
  entrada: PostComment
  post: ChatMessage
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
  onResponder?: (() => void) | undefined
  children?: React.ReactNode
}): React.JSX.Element {
  const minha = entrada.reaccoes.find((ficha) => ficha.minha)?.emoji ?? null
  return (
    <li className={entrada.sender === fonte.me ? "conversa-item meu" : "conversa-item"}>
      <div className="conversa-linha">
        <Avatar profile={fonte.directory.get(entrada.sender)} fallback={entrada.sender[1] ?? "?"} endereco={entrada.sender} />
        <div className="conversa-coluna">
          <div className="conversa-balao">
            <span className="comment-who">
              <span className="comment-name">
                <NomeDePessoa nome={fonte.nameFor(entrada.sender)} endereco={entrada.sender} />
              </span>
              <time className="comment-when" title={formatStamp(entrada.postedAt)}>
                {formatRelative(entrada.postedAt)}
              </time>
              {entrada.sender === fonte.me && (
                <button
                  type="button"
                  className="comment-delete"
                  title={strings.social.commentDelete}
                  aria-label={strings.social.commentDelete}
                  onClick={() => accoes.deleteComment(post, entrada.id)}
                >
                  ×
                </button>
              )}
            </span>
            {entrada.respondeA && <span className="conversa-em-resposta">{strings.feed.emRespostaA(fonte.nameFor(entrada.respondeA))}</span>}
            <p className="comment-text">
              <RichText>{entrada.body}</RichText>
            </p>
          </div>
          <div className="conversa-accoes">
            <BotaoDeReaccao
              compacto
              minha={minha}
              total={entrada.reaccoes.reduce((n, ficha) => n + ficha.quem.length, 0)}
              onEscolher={(emoji) => accoes.reagir(post, emoji, entrada.id)}
            />
            <ResumoDeReaccoes reaccoes={entrada.reaccoes} aoLadoDoBotao={{ minha }} />
            {onResponder && (
              <button type="button" className="conversa-responder" onClick={onResponder}>
                {strings.feed.responder}
              </button>
            )}
          </div>
        </div>
      </div>
      {children}
    </li>
  )
}

/**
 * The conversation about one post: beside it in Focus, in a sheet on the phone.
 *
 * Top-level comments oldest first; replies hang under their comment, indented
 * once (the fold flattens deeper chains to two levels and keeps who a reply
 * answers). Each comment has its reactions (the fixed seven) and Reply.
 *
 * The header says exactly who can read it: the people in the author's feed
 * group (or, in a community room, the people who can see the room). Never
 * "mutual friends": that is not what the group is.
 */
export function ConversaDaPublicacao({
  post,
  fonte,
  accoes,
}: {
  post: ChatMessage
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
}): React.JSX.Element {
  const [texto, setTexto] = useState("")
  /** The comment being answered, if any. */
  const [resposta, setResposta] = useState<PostComment | null>(null)
  const vivos = useRef({ texto, resposta })
  vivos.current = { texto, resposta }
  const caixa = useRef<HTMLTextAreaElement | null>(null)
  const formatar = useAtalhosDeFormatacao(texto, setTexto)
  const autor = fonte.nameFor(post.sender)
  const { comments } = fonte.engagement.get(post.payload.id ?? "") ?? NO_ENGAGEMENT
  const aberta = fonte.comentariosAbertos?.(post) ?? true
  const { topo, respostas } = useMemo(() => {
    const ordenados = [...comments].sort((a, b) => a.postedAt - b.postedAt)
    const porPai = new Map<string, PostComment[]>()
    for (const c of ordenados) {
      if (!c.parent) continue
      porPai.set(c.parent, [...(porPai.get(c.parent) ?? []), c])
    }
    return { topo: ordenados.filter((c) => !c.parent), respostas: porPai }
  }, [comments])
  const responderA = (entrada: PostComment): void => {
    setResposta(entrada)
    caixa.current?.focus()
  }
  const enviar = (): void => {
    const corpo = texto.trim()
    if (!corpo) return
    const alvo = resposta
    setTexto("")
    setResposta(null)
    void accoes.comment(post, corpo, alvo?.id).then((saiu) => {
      // Not sent: the text goes back to the box, with who it answered, unless
      // the person is already writing something else (L-10, 1.4.20).
      if (saiu || vivos.current.texto.trim() !== "" || vivos.current.resposta) return
      setTexto(corpo)
      setResposta(alvo)
    })
  }
  return (
    <aside className="conversa-pub" aria-label={strings.feed.conversaSobre(autor)}>
      <header className="conversa-cabecalho">
        <h2>{strings.feed.conversaSobre(autor)}</h2>
        <p className="conversa-quem">
          <LockIcon size={12} />
          <span>{fonte.tipo === "sala" ? strings.feed.quemVeSala : strings.feed.quemVeAmigos(autor)}</span>
        </p>
      </header>
      <div className="conversa-corpo">
        {topo.length === 0 ? (
          <p className="comments-empty">{strings.social.commentsEmpty}</p>
        ) : (
          <ul className="conversa-lista">
            {topo.map((entrada) => {
              const filhos = respostas.get(entrada.id) ?? []
              return (
                <ItemDaConversa key={entrada.id} entrada={entrada} post={post} fonte={fonte} accoes={accoes} onResponder={aberta ? () => responderA(entrada) : undefined}>
                  {filhos.length > 0 && (
                    <ul className="conversa-respostas" aria-label={strings.feed.respostas}>
                      {filhos.map((filho) => (
                        <ItemDaConversa key={filho.id} entrada={filho} post={post} fonte={fonte} accoes={accoes} onResponder={aberta ? () => responderA(filho) : undefined} />
                      ))}
                    </ul>
                  )}
                </ItemDaConversa>
              )
            })}
          </ul>
        )}
      </div>
      {aberta && (
        <form
          className="conversa-escrever"
          onSubmit={(evento) => {
            evento.preventDefault()
            enviar()
          }}
        >
          {resposta && (
            <p className="conversa-a-responder">
              <span>{strings.feed.aResponderA(fonte.nameFor(resposta.sender))}</span>
              <button type="button" className="ghost" aria-label={strings.feed.cancelarResposta} title={strings.feed.cancelarResposta} onClick={() => setResposta(null)}>
                ×
              </button>
            </p>
          )}
          <div className="conversa-escrever-linha">
            <textarea
              ref={caixa}
              rows={1}
              value={texto}
              placeholder={strings.feed.responderA(resposta ? fonte.nameFor(resposta.sender) : autor)}
              maxLength={COMENTARIO_MAX}
              onChange={(evento) => setTexto(evento.target.value)}
              onKeyDown={(evento) => {
                if (formatar(evento)) return
                if (evento.key === "Escape" && resposta) {
                  setResposta(null)
                  return
                }
                if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
                  evento.preventDefault()
                  enviar()
                }
              }}
            />
            <button type="submit" className="conversa-enviar" aria-label={strings.feed.enviarComentario} title={strings.feed.enviarComentario} disabled={texto.trim().length === 0}>
              <EnviarIcon size={16} />
            </button>
          </div>
        </form>
      )}
    </aside>
  )
}
