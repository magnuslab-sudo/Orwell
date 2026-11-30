import { ticketThread, type StoredChatMessage, type Ticket, type TicketLine } from "@enclave/client-core"
import type { ChatMessage } from "../types.js"
import { useEffect, useMemo, useRef } from "react"
import type { EnclaveBridge } from "../bridge.js"

/**
 * The frame of tickets in the open room, and the conversation of the open
 * ticket.
 *
 * **Reread from the core, not folded here.** Who decides what a ticket says is
 * `ticketsOf`, in the session, because permission to handle depends on
 * `powersOf`, which knows the channel foundation and the roles saved in the
 * vault. A second fold written in this layer would have to repeat that judgment,
 * and disagreed with it on the first hard case: a channel with no known
 * foundation, a deleted role, a person who gained the position two minutes ago.
 *
 * `messages` is the trigger, not the source: same choice as `useRooms`. A
 * message arrives, reread the vault, which has it by then, because the core
 * saves before emitting. The ticket's OWN conversation is what folds here, over
 * the messages the interface already has, because that depends on no permission:
 * it is the messages with that mark, and nothing else.
 *
 * A host that knows nothing of tickets returns an empty frame instead of
 * breaking, like what happens with rooms and categories. See `bridge.ts`.
 */
/** One empty array for every "no tickets", so setting it twice is no update. */
const SEM_TICKETS: Ticket[] = []

/** Same tickets, same order, same content: the core rebuilds the list on each read. */
export function mesmosTickets(a: readonly Ticket[], b: readonly Ticket[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false
  return true
}

export function useTickets(
  bridge: EnclaveBridge,
  channel: string | null,
  room: string,
  /** The layout of the room. Outside a ticket room, this does not work. */
  layout: string | undefined,
  messages: ChatMessage[],
  aberto: string | null,
): { tickets: Ticket[]; linhas: TicketLine[] } {
  /*
    Derived in render, with no state and no effect. The effect set the state on
    every `messages` change, and during catch-up that was the setter where React
    stopped at its nested-update limit: "Maximum update depth exceeded" (React
    error 185), Error 901 on the screen (field crash reports 8 and 9). A
    same-value set does not help: while the component has other work pending,
    it is still an update and still reaches that check (audit A-029). The ref
    keeps the same array when the core reads the same tickets again.
  */
  const anteriores = useRef<Ticket[]>(SEM_TICKETS)
  const tickets = useMemo(() => {
    if (channel === null || layout !== "tickets") return SEM_TICKETS
    const lidos = bridge.channels.tickets?.(channel, room) ?? SEM_TICKETS
    return mesmosTickets(anteriores.current, lidos) ? anteriores.current : lidos
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `messages` is the trigger for re-reading the vault
  }, [bridge, channel, room, layout, messages])
  useEffect(() => {
    anteriores.current = tickets
  }, [tickets])

  /**
   * The conversation of the open ticket, from the vault like the frame, read again
   * on each `messages` change. Memory holds only the newest page of the channel:
   * folded there, an older ticket kept its title and lost every line.
   *
   * A host without that read folds over memory. What the interface has in hand is
   * not what the vault stores: it lacks the `at`, which is read here from the
   * sender's timestamp. Reconstructed on entry, not assumed inside, the core
   * cannot start accepting a looser form for the convenience of its callers.
   */
  const linhas = useMemo((): TicketLine[] => {
    if (channel === null || aberto === null || layout !== "tickets") return []
    const doCofre = bridge.channels.ticketThread?.(channel, room, aberto)
    if (doCofre !== undefined) return doCofre
    return ticketThread(
      messages
        .filter((entrada) => entrada.channel === channel)
        .map(
          (entrada): StoredChatMessage => ({
            seq: entrada.seq,
            sender: entrada.sender,
            at: entrada.payload.sentAt ?? 0,
            payload: entrada.payload as StoredChatMessage["payload"],
          }),
        ),
      room,
      aberto,
    )
    // `messages` is the trigger for re-reading the vault, as for the frame.
  }, [bridge, channel, room, layout, messages, aberto])

  return { tickets, linhas }
}
