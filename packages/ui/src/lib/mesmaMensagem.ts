import { entryMediaBytes } from "@enclave/client-core"
import type { ChatMessage } from "../types.js"

/**
 * The same message arriving again live: same channel, same author, same type, same `id`.
 * It is the vault key (`chaveDoEvento`).
 *
 * Happens in a community. A report (S4) arrives before the server event, and the session
 * shows both copies to the interface: first the report, which goes without media bytes
 * on purpose (no card thumbnails and attachments as placeholders), then the server one,
 * with everything. Merging both would show the message twice, one without the video
 * thumbnail, with the same React `key` (the bug in 1.1.0, "app still has no
 * YouTube thumbnails in communities").
 *
 * Becomes one line, at the spot of the first. Uses the payload with more media bytes;
 * in a tie, what was already there (and the list stays the same). Returns `null` if the
 * message is new: the caller adds it as usual.
 *
 * One exception: a poll the session read as text (`votacaoSemPoder`) and then judged
 * again once its author's roles arrived (`#rejulgarVotacoes`, polls-somem). The poll
 * copy takes the line, whatever its bytes. Never the other way: only the session
 * writes that marker (a wire copy is stripped of it), and it never turns a poll into text.
 *
 * And one more: the live server copy with another time (report 440), because the author's
 * clock was wrong. Only the TIME is taken: an altered app can send the same `id` again with
 * another `sentAt` and another text, and the text on screen must not change without an edit.
 */
export function juntarCopiaAoVivo(current: ChatMessage[], message: ChatMessage): ChatMessage[] | null {
  const id = message.payload.id
  if (typeof id !== "string" || id === "") return null
  const indice = current.findIndex(
    (item) =>
      item.channel === message.channel &&
      item.sender === message.sender &&
      item.payload.t === message.payload.t &&
      item.payload.id === id,
  )
  if (indice < 0) return null
  const guardada = current[indice]!
  // The same message always says the same: another text under the same `id` is an altered app, never an edit.
  if (message.payload.body !== guardada.payload.body || message.payload.replyTo !== guardada.payload.replyTo) return current
  const rejulgada = semPoder(guardada) && !semPoder(message)
  // Same list: React does not redraw anything.
  const outraHora = message.aoVivo === true && message.payload.sentAt !== guardada.payload.sentAt
  const inteira = rejulgada || bytesDeMedia(message) > bytesDeMedia(guardada)
  if (!inteira && !outraHora) return current
  const proxima = [...current]
  proxima[indice] = { ...guardada, seq: message.seq >= 0 ? message.seq : guardada.seq, payload: inteira ? message.payload : comHora(guardada.payload, message.payload.sentAt) }
  return proxima
}

function comHora(payload: ChatMessage["payload"], sentAt: number | undefined): ChatMessage["payload"] {
  return sentAt === undefined ? payload : { ...payload, sentAt }
}

function semPoder(message: ChatMessage): boolean {
  return (message.payload as { votacaoSemPoder?: unknown }).votacaoSemPoder === true
}

function bytesDeMedia(message: ChatMessage): number {
  return entryMediaBytes({ seq: message.seq, sender: message.sender, at: 0, payload: message.payload as never })
}
