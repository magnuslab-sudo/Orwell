import { useEffect, useRef, useState } from "react"
import type { EnclaveBridge } from "../bridge.js"

/**
 * The ceiling of the opening screen after entering (founder decision, 23/11/2026).
 *
 * The opening stays while the catch-up runs, so the open room opens complete
 * instead of filling in piece by piece. It is a cap and never a fixed delay:
 * the opening leaves as soon as the open room is caught up, and at this time at
 * the latest. Without a network it does not hold at all: there is nothing to
 * wait for, and the layout has the "connecting" banner.
 *
 * Until 23/11/2026 it was "online AND 2 s more, at most 10 s": a fixed wait on
 * every start, and the room could still fill in after it.
 */
export const POST_LOGIN_CAP_MS = 5_000

/**
 * The value the hook reads, on each entry. Mutable only for tests: the
 * package's global test setup (`testes/lingua-de-teste.ts`) sets `capMs` to 0,
 * which turns the hold off, so the hundreds of App tests that wait for the
 * layout behind a fake bridge that never catches up keep running as before.
 * The hold's own tests set the value they measure.
 */
export const postLoginHold = { capMs: POST_LOGIN_CAP_MS }

function semRede(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false
}

/**
 * Should the opening screen still cover the layout after entry number `entry`?
 *
 * `done`: the open room is caught up, or the connection of this entry ended
 * (resolved or failed). `entry` counts the entries (0 = none yet): each new one
 * starts its own wait. Once released, an entry stays released: a drop or a new
 * catch-up later is the banner's job, not the opening's.
 */
export function usePostLoginHold(entry: number, done: boolean): boolean {
  const [cappedFor, setCappedFor] = useState(0)
  const [releasedFor, setReleasedFor] = useState(0)
  const [offlineFor, setOfflineFor] = useState(0)

  useEffect(() => {
    if (entry === 0) return
    const { capMs } = postLoginHold
    if (capMs <= 0) return
    const cap = setTimeout(() => setCappedFor(entry), capMs)
    // The network drops while the opening holds: nothing more will come, open now.
    const offline = (): void => setOfflineFor(entry)
    window.addEventListener("offline", offline)
    return () => {
      clearTimeout(cap)
      window.removeEventListener("offline", offline)
    }
  }, [entry])

  if (entry === 0 || releasedFor === entry || postLoginHold.capMs <= 0) return false
  const holding = !done && cappedFor !== entry && offlineFor !== entry && !semRede()
  // Latched on the render that releases, not in an effect: a drop right after
  // must not bring the opening back for one frame.
  if (!holding) setReleasedFor(entry)
  return holding
}

/**
 * Is the open room caught up, in entry number `entry`?
 *
 * Read from `bridge.on.recuperacao`, the channels whose catch-up is still to
 * run or running. The open room is caught up when a list with work in it was
 * seen in this entry and the room is no longer in the latest one (with no open
 * room: when the list is empty). The core catches up the room used last first.
 *
 * Only a number in state, set once per entry: a catch-up of a hundred channels
 * sends two hundred lists, and each one re-rendering the whole `Shell` would
 * cost more than the hold saves.
 */
export function useOpenRoomCaughtUp(bridge: EnclaveBridge, entry: number, openRoom: string | null): boolean {
  const [caughtUpFor, setCaughtUpFor] = useState(0)
  const entryRef = useRef(entry)
  entryRef.current = entry
  const openRoomRef = useRef(openRoom)
  openRoomRef.current = openRoom
  const seen = useRef({ entry: 0, work: false })

  useEffect(
    () =>
      bridge.on.recuperacao?.(({ canais }) => {
        const current = entryRef.current
        if (current === 0) return
        if (seen.current.entry !== current) seen.current = { entry: current, work: false }
        if (canais.length > 0) seen.current.work = true
        if (!seen.current.work) return
        const room = openRoomRef.current
        if (room === null ? canais.length === 0 : !canais.includes(room)) setCaughtUpFor(current)
      }),
    [bridge],
  )

  return entry !== 0 && caughtUpFor === entry
}

/**
 * Has the first history of a freshly paired device stopped arriving, in entry number `entry`? (1.4.19)
 *
 * A device that enters with "Entrar com outro aparelho" has the account and
 * no conversation yet: the first device sends them after the entry. The
 * layout used to open at once and empty, and then the list, the conversation,
 * the counters and the history bar came in one after the other. The opening
 * now holds for that entry until this says there is nothing more to wait for.
 * Read from `bridge.on.historico`:
 *  - the transfer ran and stopped running (it ended);
 *  - it cannot run, with its reason (no other device online, no connection);
 *  - the first history is no longer owed (`inicial` false: it came, or the
 *    account had none).
 * An event from before the plan arrives (not running, no reason, first history
 * still owed) is not an end: the wait goes on. The cap of `usePostLoginHold`
 * covers a first device that never answers and a history longer than the cap,
 * which then goes on under its bar, as before.
 *
 * Only a number in state, set once per entry, for the reason of
 * `useOpenRoomCaughtUp`: a transfer sends an event per page.
 */
export function useFirstSyncSettled(bridge: EnclaveBridge, entry: number): boolean {
  const [settledFor, setSettledFor] = useState(0)
  const entryRef = useRef(entry)
  entryRef.current = entry
  const seen = useRef({ entry: 0, ran: false })

  useEffect(
    () =>
      bridge.on.historico?.((estado) => {
        const current = entryRef.current
        if (current === 0) return
        if (seen.current.entry !== current) seen.current = { entry: current, ran: false }
        if (estado.aTrazer) {
          seen.current.ran = true
          return
        }
        if (seen.current.ran || estado.razao !== undefined || !estado.inicial) setSettledFor(current)
      }),
    [bridge],
  )

  return entry !== 0 && settledFor === entry
}
