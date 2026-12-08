import type { ChatMessage } from "../types.js"
import { comEmendas } from "./format.js"
import { votacaoDe } from "./votacoes.js"

/**
 * The comment thread under each poll (12/2026).
 *
 * **A comment is a plain message of the polls room that replies to the poll**
 * (`replyTo` the poll's id). A reply to a comment has `replyTo` that comment, and
 * threads under the top comment it hangs from, one level deep, like the feed's
 * conversation. No new field travels: an older app (1.4.5 to 1.4.8) receives an
 * ordinary encrypted message with a reply, keeps it, and its polls room draws only
 * polls, so it shows nothing and breaks nothing.
 *
 * Folded here, at read time, from what the room holds: edits by the author, and
 * deletions by the author or by whoever moderates (`comEmendas`, `modera`). A comment
 * its author deleted is gone; one a moderator deleted stays as a line without its
 * text, so the replies under it keep their place. Neither counts.
 *
 * Who wrote it is the sender authenticated by MLS. A comment counts only in the
 * poll's own room: a reply from elsewhere does not join the thread.
 */

export type ComoFoiApagado = "autor" | "moderacao" | null

export interface ComentarioListado {
  id: string
  /** The comment as it reads now (edits applied; without text when moderated). */
  message: ChatMessage
  /** The comment this one answers, when it answers a comment and not the poll. */
  respondeA: string | null
  apagado: ComoFoiApagado
  /** Replies under a top comment, oldest first. Always empty on a reply. */
  respostas: ComentarioListado[]
}

export interface FioDaVotacao {
  /** Top comments, oldest first, each with its replies. */
  comentarios: ComentarioListado[]
  /** The comments that still say something: deleted ones do not count. */
  total: number
}

/** How far a reply chain is followed to find its poll. Deeper is an altered client. */
const PROFUNDIDADE_MAX = 64

type Payload = ChatMessage["payload"] & { replyTo?: string; room?: string }

const salaDe = (message: ChatMessage): string => (message.payload as Payload).room ?? ""
const quando = (a: ComentarioListado, b: ComentarioListado): number =>
  (a.message.payload.sentAt ?? 0) - (b.message.payload.sentAt ?? 0) || a.message.seq - b.message.seq

export function comentariosDasVotacoes(
  messages: readonly ChatMessage[],
  channel: string,
  modera: (quem: string) => boolean,
): Map<string, FioDaVotacao> {
  const doCanal = messages.filter((message) => message.channel === channel)
  // Every message as it came, by id: the chain goes through deleted comments too.
  const originais = new Map<string, ChatMessage>()
  const votacoes = new Map<string, string>()
  for (const message of doCanal) {
    const id = message.payload.id
    if (message.payload.t !== "message" || !id || originais.has(id)) continue
    originais.set(id, message)
    if (votacaoDe(message.payload) !== null) votacoes.set(id, salaDe(message))
  }
  const fios = new Map<string, FioDaVotacao>()
  if (votacoes.size === 0) return fios

  const vivas = new Map<string, ChatMessage>()
  for (const message of comEmendas(
    doCanal.filter((message) => ["message", "edit", "redact"].includes(message.payload.t)),
    { modera },
  )) {
    if (message.payload.id) vivas.set(message.payload.id, message)
  }

  /** The poll a comment hangs from and the top comment it threads under, or null. */
  const raizDe = (id: string): { votacao: string; topo: string } | null => {
    let actual = id
    let topo = id
    for (let passo = 0; passo < PROFUNDIDADE_MAX; passo++) {
      const alvo = (originais.get(actual)?.payload as Payload | undefined)?.replyTo
      if (!alvo) return null
      if (votacoes.has(alvo)) return { votacao: alvo, topo }
      topo = alvo
      actual = alvo
    }
    return null
  }

  const porId = new Map<string, ComentarioListado>()
  const respostasPorTopo = new Map<string, ComentarioListado[]>()
  for (const [id, original] of originais) {
    if (votacoes.has(id) || !(original.payload as Payload).replyTo) continue
    const raiz = raizDe(id)
    if (!raiz || votacoes.get(raiz.votacao) !== salaDe(original)) continue
    const viva = vivas.get(id)
    const apagado: ComoFoiApagado = !viva ? "autor" : viva.payload.moderada === true ? "moderacao" : null
    const respondeA = (original.payload as Payload).replyTo ?? null
    const item: ComentarioListado = {
      id,
      message: viva ?? { ...original, payload: { t: "message", id, ...(original.payload.sentAt !== undefined ? { sentAt: original.payload.sentAt } : {}) } },
      respondeA: respondeA === raiz.votacao ? null : respondeA,
      apagado,
      respostas: [],
    }
    porId.set(id, item)
    let fio = fios.get(raiz.votacao)
    if (!fio) fios.set(raiz.votacao, (fio = { comentarios: [], total: 0 }))
    if (apagado === null) fio.total += 1
    if (raiz.topo === id) fio.comentarios.push(item)
    else respostasPorTopo.set(raiz.topo, [...(respostasPorTopo.get(raiz.topo) ?? []), item])
  }
  for (const [topo, respostas] of respostasPorTopo) {
    const pai = porId.get(topo)
    // The top comment of these replies is in another room: the replies go with it.
    if (pai) pai.respostas = respostas.sort(quando)
  }
  for (const fio of fios.values()) {
    // A deleted top comment with no reply left under it says nothing: it goes.
    fio.comentarios = fio.comentarios.filter((item) => item.apagado !== "autor" || item.respostas.length > 0).sort(quando)
  }
  return fios
}
