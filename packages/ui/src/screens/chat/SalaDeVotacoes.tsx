import { useId, useState } from "react"
import { Votacao } from "../../components/Votacao.js"
import { Button } from "../../components/Button.js"
import { formatarDataEHora } from "../../lib/format.js"
import { useAgora } from "../../hooks/useAgora.js"
import { useEcraLargo } from "../../hooks/useEcraLargo.js"
import type { ComentarioListado, FioDaVotacao } from "../../lib/comentariosDasVotacoes.js"
import { BotaoDosComentarios, FioDeComentarios, FolhaDeComentarios, type ComentarioPendente } from "./ComentariosDaVotacao.js"
import type { RastoDeVotacao, VotacaoListada } from "../../lib/listarVotacoes.js"
import type { ChatMessage } from "../../types.js"
import { strings } from "../../strings.js"

type Separador = "abertas" | "fechadas"

/**
 * The comments under each poll (12/2026). Absent: no thread is drawn (a host without them).
 * Each poll keeps its own thread; the caller folds them (`comentariosDasVotacoes`) and sends.
 */
export interface ComentariosDaSala {
  fios: ReadonlyMap<string, FioDaVotacao>
  /** The comments of this poll that left this device and have no echo yet. */
  pendentes: (votacao: VotacaoListada) => readonly ComentarioPendente[]
  podeComentar: boolean
  onComentar: (votacao: VotacaoListada, texto: string, respondeA: string | null) => void
  podeApagar: (comentario: ComentarioListado) => boolean
  onApagar: (comentario: ComentarioListado) => void
  onRetry?: ((id: string) => void) | undefined
  onDiscard?: ((id: string) => void) | undefined
}

/** One row of the list: a poll, or the trace of one. Exactly one of the two. */
type Item = { votacao: VotacaoListada; rasto?: undefined } | { rasto: RastoDeVotacao; votacao?: undefined }

const quando = (item: Item): number => (item.votacao ?? item.rasto).message.payload.sentAt ?? 0

/**
 * The screen of a polls room: polls as cards, and no conversation.
 *
 * It takes the place of the chat in the same slot as the ticket board. A poll is still an
 * encrypted message of this room, sent and received by the same protocol; what is gone is
 * the conversation around it. The cards are the ones of the chat (`Votacao`), with voting on.
 *
 * **"Closed" is the real close of the poll**: its deadline passed, or its author or a
 * moderator closed it (`fechosDe`). That is read against this device's clock only to decide
 * the tab; the count itself never depends on it.
 *
 * Who may create one is decided by the caller (`onNova` absent means this account cannot
 * write in the room, read-only rooms and roles included): without it the button does not
 * appear, the house rule, and a sentence says why.
 *
 * **What is no longer a poll leaves a trace** (`rastos`, diag-votacao): a deleted poll says
 * who deleted it (its author, or moderation), and a poll from someone without the power to
 * create polls shows its text with a note. Before, both left the room empty. A trace sits in
 * the tab the poll would be in, by its deadline, among the polls by date.
 */
export function SalaDeVotacoes({
  nome,
  votacoes,
  rastos = [],
  nameFor,
  onVotar,
  podeFechar,
  onFechar,
  onNova,
  podeEliminar = () => false,
  onEliminar,
  comentarios,
}: {
  nome: string
  votacoes: VotacaoListada[]
  /** Deleted polls and polls without the power, as traces (see `rastosDeVotacoes`). */
  rastos?: RastoDeVotacao[]
  nameFor: (address: string) => string
  onVotar?: ((message: ChatMessage, opcao: number) => void) | undefined
  /** Can this account close this poll? Its author, or whoever moderates. */
  podeFechar: (votacao: VotacaoListada) => boolean
  onFechar: (votacao: VotacaoListada) => void
  onNova?: (() => void) | undefined
  /** Can this account delete this poll? Its author, or whoever moderates (1.3.21). Absent: nobody. */
  podeEliminar?: ((votacao: VotacaoListada) => boolean) | undefined
  /** Delete the poll: the caller confirms and sends the message tombstone. */
  onEliminar?: ((votacao: VotacaoListada) => void) | undefined
  comentarios?: ComentariosDaSala | undefined
}): React.JSX.Element {
  const [separador, setSeparador] = useState<Separador>("abertas")
  const id = useId()
  /** The threads open in place (wide screen), and the one open in the sheet (phone). */
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(() => new Set())
  const [naFolha, setNaFolha] = useState<string | null>(null)
  const largo = useEcraLargo()
  const propsDoFio = (votacao: VotacaoListada) =>
    comentarios && {
      pergunta: votacao.votacao.question,
      fio: comentarios.fios.get(votacao.id),
      pendentes: comentarios.pendentes(votacao),
      nameFor,
      podeComentar: comentarios.podeComentar,
      onComentar: (texto: string, respondeA: string | null) => comentarios.onComentar(votacao, texto, respondeA),
      podeApagar: comentarios.podeApagar,
      onApagar: comentarios.onApagar,
      onRetry: comentarios.onRetry,
      onDiscard: comentarios.onDiscard,
    }
  const alternar = (votacao: VotacaoListada): void => {
    if (!largo) {
      setNaFolha(votacao.id)
      return
    }
    setAbertos((antes) => {
      const depois = new Set(antes)
      if (depois.has(votacao.id)) depois.delete(votacao.id)
      else depois.add(votacao.id)
      return depois
    })
  }
  const daFolha = naFolha === null ? undefined : votacoes.find((votacao) => votacao.id === naFolha)
  const fioDaFolha = daFolha ? propsDoFio(daFolha) : undefined
  // Wakes the screen when the next deadline passes, so a poll moves tab by itself.
  const agora = useAgora([...votacoes, ...rastos].map((item) => item.fechoEm))
  const estaFechada = (item: { fechoEm: number | null }): boolean => item.fechoEm !== null && item.fechoEm <= agora
  // Polls and traces together, newest first, as the polls already were.
  const itens: Item[] = [
    ...votacoes.map((votacao): Item => ({ votacao })),
    ...rastos.map((rasto): Item => ({ rasto })),
  ].sort((a, b) => quando(b) - quando(a))
  const abertas = itens.filter((item) => !estaFechada(item.votacao ?? item.rasto))
  const fechadas = itens.filter((item) => estaFechada(item.votacao ?? item.rasto))
  const mostradas = separador === "abertas" ? abertas : fechadas

  return (
    <section className="votacoes-pagina" aria-label={nome}>
      {/* Full width of the main area (no member column in this room); the content keeps a readable
          width in the middle, so the result bars never stretch across a 2560 px monitor. */}
      <div className="votacoes-pagina-miolo">
      <header className="votacoes-pagina-topo">
        <h2>{nome}</h2>
        {onNova && (
          <Button variant="primary" type="button" onClick={onNova}>
            {strings.salaDeVotacoes.nova}
          </Button>
        )}
      </header>
      {!onNova && <p className="hint">{strings.salaDeVotacoes.soLeitura}</p>}

      <div className="votacoes-pagina-separadores" role="tablist" aria-label={strings.salaDeVotacoes.separadores}>
        {(
          [
            ["abertas", strings.salaDeVotacoes.abertas, abertas.length],
            ["fechadas", strings.salaDeVotacoes.fechadas, fechadas.length],
          ] as const
        ).map(([qual, texto, quantas]) => (
          <button
            key={qual}
            type="button"
            role="tab"
            id={`${id}-${qual}`}
            aria-selected={separador === qual}
            aria-controls={`${id}-lista`}
            className={separador === qual ? "votacoes-separador activo" : "votacoes-separador"}
            onClick={() => setSeparador(qual)}
          >
            {texto} <span className="votacoes-contagem">{quantas}</span>
          </button>
        ))}
      </div>

      <div id={`${id}-lista`} role="tabpanel" aria-labelledby={`${id}-${separador}`} className="votacoes-pagina-lista">
        {mostradas.length === 0 ? (
          <p className="hint votacoes-pagina-vazia">
            {separador === "abertas" ? strings.salaDeVotacoes.semAbertas : strings.salaDeVotacoes.semFechadas}
          </p>
        ) : (
          <ul>
            {mostradas.map(({ votacao, rasto }) =>
              rasto ? (
                <li key={rasto.id} className="votacoes-pagina-cartao votacoes-pagina-rasto">
                  {rasto.tipo === "semPoder" && rasto.message.payload.body && (
                    <p className="votacoes-pagina-texto">{rasto.message.payload.body}</p>
                  )}
                  <p className="hint">
                    {rasto.tipo === "autor"
                      ? strings.salaDeVotacoes.eliminadaPeloAutor
                      : rasto.tipo === "moderacao"
                        ? strings.salaDeVotacoes.eliminadaPorModeracao
                        : strings.salaDeVotacoes.semPoder}
                  </p>
                  <p className="votacoes-pagina-meta">
                    {strings.salaDeVotacoes.deQuem(nameFor(rasto.message.sender), formatarDataEHora(rasto.message.payload.sentAt))}
                  </p>
                </li>
              ) : (
                votacao && (
              <li key={votacao.id} className="votacoes-pagina-cartao">
                <Votacao
                  votacao={votacao.votacao}
                  apuramento={votacao.apuramento}
                  nameFor={nameFor}
                  {...(onVotar ? { onVote: (opcao: number) => onVotar(votacao.message, opcao) } : {})}
                />
                <p className="votacoes-pagina-meta">
                  {strings.salaDeVotacoes.deQuem(
                    nameFor(votacao.message.sender),
                    formatarDataEHora(votacao.message.payload.sentAt),
                  )}
                </p>
                {comentarios && (
                  <BotaoDosComentarios
                    total={comentarios.fios.get(votacao.id)?.total ?? 0}
                    aberto={largo ? abertos.has(votacao.id) : naFolha === votacao.id}
                    controla={largo ? `${id}-comentarios-${votacao.id}` : undefined}
                    onClick={() => alternar(votacao)}
                  />
                )}
                {((!estaFechada(votacao) && podeFechar(votacao)) || (onEliminar && podeEliminar(votacao))) && (
                  <div className="votacoes-pagina-accoes">
                    {!estaFechada(votacao) && podeFechar(votacao) && (
                      <Button variant="ghost" type="button" onClick={() => onFechar(votacao)}>
                        {strings.votacao.fechar}
                      </Button>
                    )}
                    {onEliminar && podeEliminar(votacao) && (
                      <Button variant="danger" type="button" onClick={() => onEliminar(votacao)}>
                        {strings.votacao.eliminar}
                      </Button>
                    )}
                  </div>
                )}
                {largo && abertos.has(votacao.id) && (() => {
                  const fio = propsDoFio(votacao)
                  return fio ? <FioDeComentarios {...fio} id={`${id}-comentarios-${votacao.id}`} /> : null
                })()}
              </li>
                )
              ),
            )}
          </ul>
        )}
      </div>
      </div>
      {fioDaFolha && <FolhaDeComentarios {...fioDaFolha} onClose={() => setNaFolha(null)} />}
    </section>
  )
}
