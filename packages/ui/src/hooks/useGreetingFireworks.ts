import { useEffect, useRef, useState } from "react"
import { greetingGate, hasSeasonalGreeting, seasonalTouchesAllowed } from "../lib/seasonal.js"
import type { ChatMessage } from "../types.js"
import type { OutboxEntry } from "./useOutbox.js"
import { chaveDe } from "./usePorLer.js"

/**
 * When a conversation shows a new year greeting, its viewer gets a few seconds
 * of fireworks (1.4.22). This hook decides when; `ConversationFireworks` draws it.
 *
 * It counts three moments, and only these:
 *
 * - a greeting I just sent: as soon as it is pending, before the echo;
 * - a greeting that just arrived live (`aoVivo`) in the open conversation;
 * - the first unread message, frozen at entry (`usePorLer`), when it is a
 *   greeting and on screen as the conversation opens.
 *
 * Never history: what was there when the conversation opened, what the vault
 * or a recovery brings after it opened, and older lines paged in while
 * scrolling all lack `aoVivo` and are not the first unread, so they never
 * play. `greetingGate` adds the rest: once per message, ever, and once
 * every 30 s per room.
 *
 * Outside the window, or with "Seasonal touches" off, nothing is looked at.
 *
 * Everything happens on this device, on text it already decrypted to show.
 * Nothing is sent, stored or reported.
 */

export interface GreetingBurst {
  /** A new number for each burst: the drawing restarts on a change. */
  id: number
  /** The conversation it belongs to: a burst never follows the reader into another one. */
  conversa: string
}

export interface GreetingInput {
  /** The conversation key (channel and room), like `Timeline`'s `conversa`. */
  conversa: string
  messages: readonly ChatMessage[]
  pending: readonly OutboxEntry[]
  /** The key (`chaveDe`) of the first unread message, frozen at entry; null when nothing is unread. */
  firstUnread: string | null
  /** Folded messages (a blocked person): never a greeting. */
  hidden?: ((message: ChatMessage) => boolean) | undefined
  /** Whether this message's line is on screen now. */
  inView: (message: ChatMessage) => boolean
}

/** How far from the end a new live line is looked for. Live lines arrive at the end; older pages arrive at the start. */
const TAIL = 50

interface Visit {
  conversa: string
  /** Every line this visit has already looked at, so each is judged once. */
  known: Set<string>
  firstUnreadChecked: boolean
}

function pendingKey(entry: OutboxEntry): string {
  return `${entry.channel}:${entry.id}`
}

export function useGreetingFireworks({ conversa, messages, pending, firstUnread, hidden, inView }: GreetingInput): GreetingBurst | null {
  const [burst, setBurst] = useState<GreetingBurst | null>(null)
  const visit = useRef<Visit | null>(null)
  // Read at the moment of deciding, not tracked: a new function each render must not re-run the effect.
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden
  const inViewRef = useRef(inView)
  inViewRef.current = inView

  useEffect(() => {
    if (!seasonalTouchesAllowed()) {
      visit.current = null
      return
    }
    const isGreeting = (message: ChatMessage): boolean =>
      message.payload.t === "message" && !(hiddenRef.current?.(message) ?? false) && hasSeasonalGreeting(message.payload.body)
    const candidates: string[] = []
    let current = visit.current
    if (!current || current.conversa !== conversa) {
      // A new visit: everything already here is history.
      current = { conversa, known: new Set(), firstUnreadChecked: false }
      for (const message of messages) current.known.add(chaveDe(message))
      for (const entry of pending) current.known.add(pendingKey(entry))
      visit.current = current
    } else {
      for (let i = messages.length - 1; i >= Math.max(0, messages.length - TAIL); i--) {
        const message = messages[i] as ChatMessage
        const key = chaveDe(message)
        if (current.known.has(key)) continue
        current.known.add(key)
        if (message.aoVivo === true && isGreeting(message)) candidates.push(key)
      }
      for (const entry of pending) {
        const key = pendingKey(entry)
        if (current.known.has(key)) continue
        current.known.add(key)
        if (hasSeasonalGreeting(entry.body)) candidates.push(key)
      }
    }
    if (!current.firstUnreadChecked && firstUnread !== null) {
      current.firstUnreadChecked = true
      let first: ChatMessage | undefined
      for (let i = messages.length - 1; i >= 0 && !first; i--) if (chaveDe(messages[i] as ChatMessage) === firstUnread) first = messages[i]
      if (first && isGreeting(first) && inViewRef.current(first)) candidates.push(firstUnread)
    }
    const now = Date.now()
    for (const key of candidates) {
      if (!greetingGate.claim(conversa, key, now)) continue
      setBurst((previous) => ({ id: (previous?.id ?? 0) + 1, conversa }))
      break
    }
  }, [conversa, messages, pending, firstUnread])

  return burst !== null && burst.conversa === conversa ? burst : null
}
