import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import type { ConnectionState, EnclaveBridge } from "../bridge.js"
import type { ChatMessage, MessageExtras } from "../types.js"
import { strings, traduzirErro } from "../strings.js"
import type { ToastLevel } from "./useToasts.js"

/**
 * A message of ours that has not been confirmed yet.
 *
 * Every send goes through here first, which is what makes failure survivable:
 * the text lives in this entry, not in the composer, so a rejected send is a
 * visible bubble with a retry — never a silently swallowed draft.
 */
export interface OutboxEntry {
  id: string
  channel: string
  /** The room within the channel. Empty is the default room. */
  room?: string
  body: string
  /**
   * Images and cards that go with the text.
   *
   * Stored HERE and not in the outbox for the same reason as text: a failed
   * send must stay recoverable. Without this, a photo picked, compressed, and
   * rejected by the network would vanish with nothing left to retry, and the
   * person would have to fetch it from disk again.
   */
  extras?: MessageExtras
  at: number
  /**
   * `waiting` is the message typed without connection: it lives here, visible
   * in the conversation, and leaves on its own when the connection returns. Not
   * a failure, so no red warning: the person did their part, and the network
   * is what cannot act yet.
   */
  state: "sending" | "failed" | "waiting"
  /**
   * Why it waits. `sala`: the room is deaf on this device (1.3.25, P2), and the
   * message goes out when the room is received again, not when the connection
   * comes back. `pessoa`: a direct that waits for the other person to seat this
   * device again (Erro 612, 14/12/2026), and the message goes out when the direct
   * is in the channel list again. Absent: it waits for the connection.
   */
  motivo?: "sala" | "pessoa"
}

/** The core error of a send held in a deaf room. See `CANAL_SURDO` in the core. */
export const SALA_SURDA = "this device is not receiving this channel"

/** The core error of a send held in a direct that waits for the other person. See `directaAEspera.ts` in the core. */
export const DIRECTA_A_ESPERA = "this conversation is waiting for the other person"

/**
 * Core errors that mean "no path forward", not "rejected". A message hitting
 * one of these waits for connection with no warning.
 */
export const SEM_LIGACAO: ReadonlySet<string> = new Set([
  "no connection to the server",
  "the connection dropped",
  "could not reach the homeserver",
  "the connection was replaced",
])

/**
 * We have messages that have not yet left and closing the page loses them:
 * those waiting for connection and those sending. Failed ones don't count
 * because the person already saw them fail and chose to leave them.
 */
export function haPorSair(entries: readonly OutboxEntry[]): boolean {
  return entries.some((entry) => entry.state !== "failed")
}

/**
 * The writer stopped for good (new version, or another tab got the vault). A
 * suspend for an iOS screen lock or app switch is not this: the page resumes,
 * and what waits leaves then (A-093).
 */
function paradaDeVez(bridge: EnclaveBridge): boolean {
  return bridge.session?.escreve?.() === false && bridge.session.suspensa?.() !== true
}

export type OutboxAction =
  | { type: "add"; entry: OutboxEntry }
  | { type: "remove"; id: string }
  | { type: "failed"; id: string }
  | { type: "sending"; id: string }
  | { type: "waiting"; id: string; motivo?: "sala" | "pessoa" }
  | { type: "delivered"; channel: string; body: string; id?: string; onlyById?: boolean }
  | { type: "loaded"; entries: OutboxEntry[] }

export function outboxReducer(state: OutboxEntry[], action: OutboxAction): OutboxEntry[] {
  switch (action.type) {
    case "add":
      return [...state, action.entry]
    case "loaded": {
      // The entries the disk kept across a reload (1.3.42): before what this page added, oldest first, once each.
      const ids = new Set(state.map((entry) => entry.id))
      const novas = action.entries.filter((entry) => !ids.has(entry.id))
      return novas.length === 0 ? state : [...novas, ...state]
    }
    case "remove":
      return state.filter((entry) => entry.id !== action.id)
    case "failed":
      return state.map((entry) => (entry.id === action.id ? { ...entry, state: "failed" as const } : entry))
    case "sending":
      return state.map((entry) => {
        if (entry.id !== action.id) return entry
        const { motivo: _motivo, ...resto } = entry
        return { ...resto, state: "sending" as const }
      })
    case "waiting":
      return state.map((entry) => {
        if (entry.id !== action.id) return entry
        const { motivo: _motivo, ...resto } = entry
        return { ...resto, state: "waiting" as const, ...(action.motivo ? { motivo: action.motivo } : {}) }
      })
    case "delivered": {
      // By id when the message carries the entry's (1.3.42: the bridge sends it as the message id).
      if (action.id !== undefined && state.some((entry) => entry.id === action.id)) {
        return state.filter((entry) => entry.id !== action.id)
      }
      // An echo with the server's seq (the public room) matches by id only: a body is not ours.
      if (action.onlyById) return state
      /**
       * The session emitted one of our own messages. Its payload id is a UUID
       * the bridge minted after the outbox entry was created, so there is no
       * shared id to correlate on. Dedup is pragmatic instead: drop the oldest
       * entry still "sending" with the same channel and body — entries are
       * appended in send order, so the first match is the oldest.
       */
      const match = state.find(
        (entry) => entry.state === "sending" && entry.channel === action.channel && entry.body === action.body,
      )
      if (!match) return state
      return state.filter((entry) => entry.id !== match.id)
    }
  }
}

/**
 * The outbox: our sends, tracked from submit until the session confirms them.
 *
 * Flow: `send` adds a "sending" entry synchronously, then calls the bridge.
 * The session emits the own message (which the shell appends to the timeline)
 * before the promise resolves, and `noteOwnMessage` removes the entry then;
 * the `.then` removal is a harmless second pass. A rejection marks the entry
 * "failed" and raises an error toast, retrying is safe, because a retry is a
 * brand-new encryption, never a nonce reuse.
 *
 * Without connection, the message never reaches the bridge: it enters as
 * `waiting` and leaves when connection returns, in the order it was typed. A
 * send that fails because the connection dropped mid-send goes back to
 * `waiting`, not `failed`: nobody rejected it, there was just no path forward.
 *
 * A send held in a deaf room (`SALA_SURDA`, 1.3.25) also waits, with `motivo:
 * "sala"`, and goes out when the room leaves `surdos`. The core decides what is
 * deaf; this only keeps the text and tries again.
 *
 * **No send sound** (16/11/2026). Sending is an event of this account, and
 * no sound or notice plays for one, from this device or any other. The sound it
 * had (since 3/11/2026) is gone, with its switch.
 */
const SEM_SURDOS: ReadonlySet<string> = new Set()
const SEM_CANAIS: readonly string[] = []

export function useOutbox(
  bridge: EnclaveBridge,
  connection: ConnectionState,
  notify: (detail: string, level?: ToastLevel) => void,
  /** The deaf rooms now. See `bridge.on.surdez`. */
  surdos: ReadonlySet<string> = SEM_SURDOS,
  /** The channels this device has a group in. A direct that waited for the other person sends when it enters. */
  canais: readonly string[] = SEM_CANAIS,
): {
  entries: OutboxEntry[]
  send: (channel: string, body: string, room?: string, extras?: MessageExtras) => void
  retry: (id: string) => void
  discard: (id: string) => void
  noteOwnMessage: (message: ChatMessage) => void
} {
  const [entries, dispatch] = useReducer(outboxReducer, [])
  /** Waiting messages whose write to disk failed (R1-40): a durable outbox does not keep these across a close. */
  const [foraDoDisco, setForaDoDisco] = useState<ReadonlySet<string>>(() => new Set())

  // Mirrored into a ref so callbacks registered once (session events, the
  // reconnect effect) always see the current list.
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const connectionRef = useRef(connection)
  connectionRef.current = connection

  const deliver = useCallback(
    (entry: OutboxEntry) => {
      void bridge.channels
        .send(entry.channel, entry.body, entry.room, entry.extras, entry.id)
        .then(() => {
          dispatch({ type: "remove", id: entry.id })
        })
        .catch((error: Error) => {
          // Held in a deaf room: nobody refused it, and there is no warning. The room says why.
          if (error.message === SALA_SURDA) {
            dispatch({ type: "waiting", id: entry.id, motivo: "sala" })
            return
          }
          // A direct that waits for the other person (Erro 612): held, never failed. It goes out when the seat arrives.
          if (error.message === DIRECTA_A_ESPERA) {
            dispatch({ type: "waiting", id: entry.id, motivo: "pessoa" })
            return
          }
          // By the error, not just the state: the `.catch` runs before the render that
          // changes `connectionRef`, and a drop mid-send would land on `failed` with a
          // red warning.
          if (connectionRef.current !== "online" || SEM_LIGACAO.has(error.message)) {
            dispatch({ type: "waiting", id: entry.id })
            return
          }
          dispatch({ type: "failed", id: entry.id })
          notify(traduzirErro(error), "error")
        })
    },
    [bridge, notify],
  )

  const send = useCallback(
    (channel: string, body: string, room?: string, extras?: MessageExtras) => {
      const entry: OutboxEntry = {
        id: crypto.randomUUID(),
        channel,
        body,
        ...(room ? { room } : {}),
        ...(extras ? { extras } : {}),
        at: Date.now(),
        state: connectionRef.current === "online" ? "sending" : "waiting",
      }
      // Writer stopped for good: no wait holds. See the effect below.
      if (paradaDeVez(bridge)) entry.state = "failed"
      dispatch({ type: "add", entry })
      if (entry.state === "sending") deliver(entry)
      // Typed with no connection (1.3.42): on disk now, so a reload or a kill before the connection returns keeps it.
      else if (entry.state === "waiting") {
        const { state: _state, motivo: _motivo, ...guardar } = entry
        // A write that failed (a full disk) is remembered (R1-40): the close asks for this one.
        void bridge.outbox?.guardar(guardar).catch(() => setForaDoDisco((antes) => new Set(antes).add(entry.id)))
      }
    },
    [deliver, bridge],
  )

  const retry = useCallback(
    (id: string) => {
      const entry = entriesRef.current.find((candidate) => candidate.id === id)
      if (!entry || entry.state !== "failed") return
      dispatch({ type: "sending", id })
      deliver(entry)
    },
    [deliver],
  )

  const discard = useCallback(
    (id: string) => {
      dispatch({ type: "remove", id })
      // And from the disk (1.3.42): a discarded message does not come back after a reload.
      void bridge.outbox?.descartar(id).catch(() => {})
    },
    [bridge],
  )

  /**
   * Own messages are the ones the session emits with `seq: -1` — they never
   * round-trip through MLS, so that sentinel is reliable and needs no address.
   *
   * In the public room our own message comes back with the server's real seq
   * (1.4.7, P-01): it matches by id only. The id is the entry's (the bridge
   * sends it as the message id), so a message with that id is this entry, sent,
   * also when the send timed out and the entry waits or failed.
   */
  const noteOwnMessage = useCallback((message: ChatMessage) => {
    if (message.payload.t !== "message") return
    const id = (message.payload as { id?: unknown }).id
    if (message.seq !== -1) {
      if (typeof id === "string") dispatch({ type: "delivered", channel: message.channel, body: "", id, onlyById: true })
      return
    }
    dispatch({ type: "delivered", channel: message.channel, body: message.payload.body ?? "", ...(typeof id === "string" ? { id } : {}) })
  }, [])

  /*
    The messages the disk kept across a reload, a crash or an iOS kill (1.3.42,
    P-01): read once, and they enter as `waiting`. Online, they go out now, in
    the order they were typed; offline, the reconnect effect below sends them.
    The session sends each with its id, so a message the server already has is
    not sent again.
  */
  const [duravel, setDuravel] = useState(false)
  /*
    Once per bridge, and only once the disk can be read: `deliver` changes with
    `notify`, and reading the disk again would send it all again. A read while the
    vault is still locked (the app mounts before the unlock) says "not durable"
    and finds nothing: it is asked again when the connection state moves, which
    happens after the unlock (found by the 1.3.42 battery: the waiting message
    stayed on disk after a reload).
  */
  const deliverRef = useRef(deliver)
  deliverRef.current = deliver
  const lidoDoDisco = useRef(false)
  useEffect(() => {
    const outbox = bridge.outbox
    if (!outbox || lidoDoDisco.current) return
    let vivo = true
    void outbox
      .duravel()
      .then(async (sim) => {
        if (!vivo) return
        setDuravel(sim)
        if (!sim || lidoDoDisco.current) return
        lidoDoDisco.current = true
        const pendentes = await outbox.pendentes()
        if (pendentes.length === 0) return
        const paraEnviar = connectionRef.current === "online" && !paradaDeVez(bridge)
        const entradas: OutboxEntry[] = pendentes.map((p) => ({
          id: p.id,
          channel: p.channel,
          body: p.body,
          ...(p.room ? { room: p.room } : {}),
          ...(p.extras ? { extras: p.extras } : {}),
          at: p.at,
          state: paraEnviar ? "sending" : "waiting",
        }))
        const conhecidas = new Set(entriesRef.current.map((entry) => entry.id))
        dispatch({ type: "loaded", entries: entradas })
        if (paraEnviar) for (const entrada of entradas) if (!conhecidas.has(entrada.id)) deliverRef.current(entrada)
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [bridge, connection])

  // Coming back online, every failed entry gets one automatic retry. Once per
  // transition: if it fails again it goes back to "failed" with its toast and
  // waits for a human or the next reconnect. Those waiting for connection leave
  // now, in the order they were typed.
  const previousConnection = useRef(connection)
  useEffect(() => {
    const was = previousConnection.current
    previousConnection.current = connection
    if (connection !== "online" || was === "online") return
    for (const entry of entriesRef.current) {
      if (entry.state === "failed") retry(entry.id)
      else if (entry.state === "waiting") {
        dispatch({ type: "sending", id: entry.id })
        deliver(entry)
      }
    }
  }, [connection, retry, deliver])

  /*
    A room that hears again: what waited for it goes out, in the order it was
    typed. Only when online; offline, the reconnect effect above sends it.
  */
  const surdosAntes = useRef(surdos)
  useEffect(() => {
    const antes = surdosAntes.current
    surdosAntes.current = surdos
    if (connectionRef.current !== "online") return
    for (const entry of entriesRef.current) {
      if (entry.state !== "waiting" || entry.motivo !== "sala") continue
      if (!antes.has(entry.channel) || surdos.has(entry.channel)) continue
      dispatch({ type: "sending", id: entry.id })
      deliver(entry)
    }
  }, [surdos, deliver])

  /*
    A direct that waited for the other person (Erro 612) has its seat again: what
    waited for it goes out, in the order it was typed. Only when online.
  */
  useEffect(() => {
    if (connectionRef.current !== "online") return
    const dentro = new Set(canais)
    for (const entry of entriesRef.current) {
      if (entry.state !== "waiting" || entry.motivo !== "pessoa" || !dentro.has(entry.channel)) continue
      dispatch({ type: "sending", id: entry.id })
      deliver(entry)
    }
  }, [canais, deliver])

  /*
    A writer that stopped writing (new version, or another writer got the
    vault) will never send what is waiting: say so, instead of leaving the
    "waiting for connection" mark promising a send that will not come. Read
    on each connection and list change, because the bridge does not notify:
    stopping writing closes the session, and that change brings this back.
  */
  const parada = (): boolean => paradaDeVez(bridge)
  useEffect(() => {
    if (!parada()) return
    const presas = entries.filter((entry) => entry.state === "waiting")
    if (presas.length === 0) return
    for (const entry of presas) dispatch({ type: "failed", id: entry.id })
    notify(strings.connection.separadorParado, "error")
  }, [connection, entries, bridge, notify])

  /*
    The outbox lives in memory only. Closing the tab with a waiting message
    lost it with no warning, and whoever typed on the train thought it was
    saved. The browser asks before closing; that is its choice, not ours.

    Never on a stopped tab: there nobody can save anything, and the reload
    the app itself requests (new version, ownership transferred) would pop
    "Leave site?" on top. Handled at event time, not state, because the
    `reload()` comes right after stopping, with no render in between.
  */
  // A delete, an edit or a reaction that waits and is not on the disk (A-9): the host counts them.
  const [unsavedActs, setUnsavedActs] = useState(0)
  useEffect(() => bridge.on?.unsavedActs?.(({ count }) => setUnsavedActs(count)), [bridge])

  // A durable outbox (1.3.42) keeps them across the close: then there is nothing to ask.
  const messagesAtRisk = haPorSair(entries) && (!duravel || entries.some((entry) => entry.state !== "failed" && foraDoDisco.has(entry.id)))
  const porSair = !parada() && (messagesAtRisk || unsavedActs > 0)
  useEffect(() => {
    if (!porSair) return
    const aoSair = (event: BeforeUnloadEvent): void => {
      if (bridge.session?.escreve?.() === false) return
      event.preventDefault()
    }
    window.addEventListener("beforeunload", aoSair)
    return () => window.removeEventListener("beforeunload", aoSair)
  }, [porSair])

  return { entries, send, retry, discard, noteOwnMessage }
}
