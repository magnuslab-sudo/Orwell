import { useEffect, useMemo, useRef } from "react"
import type { ChatMessage } from "../types.js"
import { isDirect, isFeed, stampOf } from "../lib/format.js"
import { marcarLido } from "../lib/estadoDaConta.js"
import { chaveDaLidaDaSala, lerSala } from "../lib/porLerPorSala.js"
import { usePaginaVisivel } from "./usePaginaVisivel.js"

/**
 * Having a room open means reading it, just as having the channel open reads
 * it. Entering it reads it up to now. After that, each newer message that arrives
 * in it while the page is on screen advances its marker to that message's time.
 * Runs after `useUnreads`, which stores where the channel was on entry.
 *
 * A message in another channel or room does not move this mark, and a hidden page
 * marks nothing (A-030). Each move is a delta in the account channel that every
 * other device decrypts in catch-up.
 *
 * `canal`: the channel on screen (`activoNoEcra`; on the phone, a channel's list
 * is not its conversation). `salaDeLeitura`: the room a message is read in.
 */
export function useLerSalaAberta(
  canal: string | null,
  sala: string,
  messages: readonly ChatMessage[],
  salaDeLeitura: (etiqueta: string) => string,
): void {
  const visivel = usePaginaVisivel()
  /** The conversation this visit already read on entry. */
  const lidaAoEntrar = useRef<string | null>(null)
  const maisRecente = useMemo(() => {
    let newest = 0
    if (!canal) return newest
    for (const message of messages) {
      if (message.channel !== canal) continue
      if (salaDeLeitura((message.payload as { room?: string }).room ?? "") !== sala) continue
      newest = Math.max(newest, stampOf(message.payload))
    }
    return newest
  }, [canal, sala, messages, salaDeLeitura])

  useEffect(() => {
    if (!canal || isDirect(canal) || isFeed(canal)) {
      lidaAoEntrar.current = null
      return
    }
    if (!visivel) return
    const conversa = `${canal}\u0000${sala}`
    let at = maisRecente
    if (lidaAoEntrar.current !== conversa) {
      lidaAoEntrar.current = conversa
      at = Math.max(Date.now(), maisRecente)
    }
    // Both marks only go up, so an `at` that is not newer changes nothing.
    lerSala(canal, sala, at)
    // And in the account, for other devices (phase 1i).
    const chave = chaveDaLidaDaSala(canal, sala)
    if (chave !== null) marcarLido(chave, at)
  }, [canal, sala, maisRecente, visivel])
}
