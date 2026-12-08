import { useId, useRef, useState } from "react"
import { Button } from "../../components/Button.js"
import { Modal } from "../../components/Modal.js"
import { formatarDataEHora } from "../../lib/format.js"
import type { ComentarioListado, FioDaVotacao } from "../../lib/comentariosDasVotacoes.js"
import { strings } from "../../strings.js"

/** A comment that left this device and has no echo yet (the outbox). */
export interface ComentarioPendente {
  id: string
  body: string
  state: "sending" | "failed" | "waiting"
  /** The comment it answers, or null when it answers the poll. */
  respondeA: string | null
}

/** The longest comment the box takes. A message body takes more; a comment is short by intent. */
export const COMENTARIO_MAX_LETRAS = 2_000

export interface ComentariosProps {
  /** The poll's question: it names the thread for a screen reader and heads the phone sheet. */
  pergunta: string
  fio: FioDaVotacao | undefined
  pendentes: readonly ComentarioPendente[]
  nameFor: (address: string) => string
  /** Can this account write in the room? Absent box and a sentence when not. */
  podeComentar: boolean
  onComentar: (texto: string, respondeA: string | null) => void
  /** Its author, or whoever moderates (`moderar`). */
  podeApagar: (comentario: ComentarioListado) => boolean
  onApagar: (comentario: ComentarioListado) => void
  onRetry?: ((id: string) => void) | undefined
  onDiscard?: ((id: string) => void) | undefined
}

/**
 * The button under a poll card that opens its comments, with the count.
 * `aria-expanded` on a wide screen, where the thread opens in place; on a phone it opens a sheet.
 */
export function BotaoDosComentarios({
  total,
  aberto,
  controla,
  onClick,
}: {
  total: number
  aberto: boolean
  controla?: string | undefined
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={aberto ? "votacao-comentarios-botao aberto" : "votacao-comentarios-botao"}
      aria-expanded={aberto}
      {...(controla ? { "aria-controls": controla } : {})}
      onClick={onClick}
    >
      {strings.comentariosDaVotacao.botao(total)}
    </button>
  )
}

/**
 * The comment thread of one poll (12/2026): the list, replies one level deep, and the box.
 *
 * Every comment is an encrypted message of the polls room, sent and received like any
 * other; this only draws what `comentariosDasVotacoes` folded. A moderator's deletion
 * leaves a line without text, so the replies keep their place.
 */
export function FioDeComentarios({
  pergunta,
  fio,
  pendentes,
  nameFor,
  podeComentar,
  onComentar,
  podeApagar,
  onApagar,
  onRetry,
  onDiscard,
  id,
}: ComentariosProps & { id?: string | undefined }): React.JSX.Element {
  const [texto, setTexto] = useState("")
  const [respostaA, setRespostaA] = useState<ComentarioListado | null>(null)
  const campo = useRef<HTMLTextAreaElement | null>(null)
  const idDoCampo = useId()
  const comentarios = fio?.comentarios ?? []

  const enviar = (): void => {
    const limpo = texto.trim()
    if (limpo === "") return
    onComentar(limpo, respostaA?.id ?? null)
    setTexto("")
    setRespostaA(null)
  }

  const responder = (comentario: ComentarioListado): void => {
    setRespostaA(comentario)
    campo.current?.focus()
  }

  const pendentesDe = (respondeA: string | null): ComentarioPendente[] => pendentes.filter((p) => p.respondeA === respondeA)

  const linhaPendente = (pendente: ComentarioPendente): React.JSX.Element => (
    <li key={pendente.id} className={`votacao-comentario pendente ${pendente.state}`}>
      <p className="votacao-comentario-texto">{pendente.body}</p>
      <p className="votacao-comentario-meta">
        {pendente.state === "failed" ? strings.comentariosDaVotacao.falhou : strings.comentariosDaVotacao.aEnviar}
        {pendente.state === "failed" && onRetry && (
          <Button variant="ghost" type="button" onClick={() => onRetry(pendente.id)}>
            {strings.comentariosDaVotacao.tentarDeNovo}
          </Button>
        )}
        {pendente.state === "failed" && onDiscard && (
          <Button variant="ghost" type="button" onClick={() => onDiscard(pendente.id)}>
            {strings.comentariosDaVotacao.descartar}
          </Button>
        )}
      </p>
    </li>
  )

  /** One comment; a top comment carries its replies (and the replies still on their way) under it. */
  const linha = (comentario: ComentarioListado, respostas?: React.ReactNode): React.JSX.Element => {
    const autor = nameFor(comentario.message.sender)
    return (
      <li key={comentario.id} className={comentario.apagado ? "votacao-comentario apagado" : "votacao-comentario"}>
        {comentario.apagado ? (
          <p className="hint votacao-comentario-texto">
            {comentario.apagado === "moderacao"
              ? strings.comentariosDaVotacao.apagadoPorModeracao
              : strings.comentariosDaVotacao.apagadoPeloAutor}
          </p>
        ) : (
          <>
            <p className="votacao-comentario-meta">
              <strong>{autor}</strong>
              <span className="sep" aria-hidden="true">
                ·
              </span>
              <span>{formatarDataEHora(comentario.message.payload.sentAt)}</span>
            </p>
            <p className="votacao-comentario-texto">{comentario.message.payload.body}</p>
            <div className="votacao-comentario-accoes">
              {podeComentar && (
                <Button
                  variant="ghost"
                  type="button"
                  ariaLabel={strings.comentariosDaVotacao.responderA(autor)}
                  onClick={() => responder(comentario)}
                >
                  {strings.comentariosDaVotacao.responder}
                </Button>
              )}
              {podeApagar(comentario) && (
                <Button
                  variant="ghost"
                  type="button"
                  ariaLabel={strings.comentariosDaVotacao.apagarDe(autor)}
                  onClick={() => onApagar(comentario)}
                >
                  {strings.comentariosDaVotacao.apagar}
                </Button>
              )}
            </div>
          </>
        )}
        {respostas}
      </li>
    )
  }

  return (
    <div className="votacao-comentarios" id={id} role="region" aria-label={strings.comentariosDaVotacao.titulo(pergunta)}>
      {comentarios.length === 0 && pendentes.length === 0 ? (
        <p className="hint votacao-comentarios-vazio">{strings.comentariosDaVotacao.vazio}</p>
      ) : (
        <ul className="votacao-comentarios-lista">
          {comentarios.map((comentario) => {
            const aCaminho = [comentario, ...comentario.respostas].flatMap((alvo) => pendentesDe(alvo.id))
            return linha(
              comentario,
              comentario.respostas.length + aCaminho.length > 0 ? (
                <ul className="votacao-respostas">
                  {comentario.respostas.map((resposta) => linha(resposta))}
                  {aCaminho.map(linhaPendente)}
                </ul>
              ) : undefined,
            )
          })}
          {pendentesDe(null).map(linhaPendente)}
        </ul>
      )}

      {podeComentar ? (
        <form
          className="votacao-comentarios-caixa"
          onSubmit={(event) => {
            event.preventDefault()
            enviar()
          }}
        >
          {respostaA && (
            <p className="votacao-comentarios-resposta">
              {strings.comentariosDaVotacao.aResponderA(nameFor(respostaA.message.sender))}
              <Button variant="ghost" type="button" onClick={() => setRespostaA(null)}>
                {strings.comentariosDaVotacao.cancelarResposta}
              </Button>
            </p>
          )}
          <label htmlFor={idDoCampo} className="sr-only">
            {strings.comentariosDaVotacao.campo}
          </label>
          <textarea
            id={idDoCampo}
            ref={campo}
            rows={2}
            value={texto}
            maxLength={COMENTARIO_MAX_LETRAS}
            placeholder={strings.comentariosDaVotacao.campo}
            onChange={(event) => setTexto(event.target.value)}
            onKeyDown={(event) => {
              // Ctrl or Cmd with Enter sends; Enter alone is a new line, as on a phone keyboard.
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                enviar()
              }
            }}
          />
          <Button variant="primary" type="submit" disabled={texto.trim() === ""}>
            {strings.comentariosDaVotacao.enviar}
          </Button>
        </form>
      ) : (
        <p className="hint">{strings.comentariosDaVotacao.soLeitura}</p>
      )}
    </div>
  )
}

/** The phone sheet with one poll's thread (narrow screens, below 841 px). */
export function FolhaDeComentarios(props: ComentariosProps & { onClose: () => void }): React.JSX.Element {
  const titulo = useId()
  const { onClose, ...resto } = props
  return (
    <Modal className="sheet votacao-comentarios-folha" labelledBy={titulo} onClose={onClose}>
      <header className="sheet-header">
        <h2 id={titulo}>{strings.comentariosDaVotacao.titulo(props.pergunta)}</h2>
        <Button variant="ghost" type="button" onClick={onClose}>
          {strings.comentariosDaVotacao.fechar}
        </Button>
      </header>
      <div className="sheet-body">
        <FioDeComentarios {...resto} />
      </div>
    </Modal>
  )
}
