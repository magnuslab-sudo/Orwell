import type { ChatMessage } from "../types.js"
import { votacaoDe } from "./votacoes.js"

/**
 * The message arrow up edits (P4.1, 1.4.16): the newest one of this account in
 * the open room that still has text to fix.
 *
 * Not a poll (its text is the question, closed by its own menu), not the line
 * of a nickname change, not one removed by moderation, not one the author deleted (a `redact` in the list),
 * and only with an id, because the edit targets the id. Only what this device
 * already holds: asking the server for older history to find it would turn a
 * key into a network request.
 */
export function ultimaMensagemPropria(mensagens: readonly ChatMessage[], eu: string | null | undefined): ChatMessage | null {
  if (!eu) return null
  const apagadas = new Set<string>()
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const mensagem = mensagens[i]!
    const payload = mensagem.payload
    if (payload.t === "redact") {
      if (payload.target) apagadas.add(payload.target)
      continue
    }
    if (mensagem.sender !== eu || payload.t !== "message") continue
    if (!payload.id || apagadas.has(payload.id)) continue
    if (payload.moderada === true || votacaoDe(payload) !== null) continue
    // The line a nickname change leaves ("Passou a usar o apelido…") is not text the person wrote (1.4.17).
    if ((payload as { apelido?: unknown }).apelido !== undefined) continue
    if (typeof payload.body !== "string" || payload.body.trim() === "") continue
    return mensagem
  }
  return null
}
