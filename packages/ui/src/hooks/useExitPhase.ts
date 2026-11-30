import { useCallback, useEffect, useRef } from "react"
import type { EnclaveBridge } from "../bridge.js"
import { refreshExitMark, setExitPhase, type ExitPhase } from "../lib/crashSignal.js"

export interface ExitPhaseInputs {
  /** The gate entered (`stage === "ready"`). */
  ready: boolean
  /** The vault's messages of this entry are on screen. */
  seeded: boolean
  online: boolean
  /** The `connect()` of this entry ended: its catch-up is done. */
  connectEnded: boolean
  /** Some channel is in the catch-up list now (`bridge.on.recuperacao`). */
  recovering: boolean
}

/** Where the page is, for the unclean-exit mark (`lib/crashSignal.ts`). */
export function phaseOf({ ready, seeded, online, connectEnded, recovering }: ExitPhaseInputs): ExitPhase {
  if (!ready) return "unlock"
  if (!seeded) return "seed"
  if (!online) return "connect"
  return recovering || !connectEnded ? "catch-up" : "idle"
}

/**
 * Keeps the phase of the unclean-exit mark. The catch-up list is read into a
 * ref, not into state: a catch-up of a hundred channels sends two hundred lists,
 * and none of them needs a render.
 */
export function useExitPhase(bridge: EnclaveBridge, inputs: Omit<ExitPhaseInputs, "recovering">): void {
  const recovering = useRef(false)
  const latest = useRef(inputs)
  latest.current = inputs
  const apply = useCallback(() => setExitPhase(phaseOf({ ...latest.current, recovering: recovering.current })), [])
  useEffect(
    () =>
      bridge.on.recuperacao?.(({ canais }) => {
        recovering.current = canais.length > 0
        apply()
        // Each catch-up page refreshes the mark: the phase alone does not change.
        if (recovering.current) refreshExitMark()
      }),
    [bridge, apply],
  )
  const { ready, seeded, online, connectEnded } = inputs
  useEffect(apply, [ready, seeded, online, connectEnded, apply])
}
