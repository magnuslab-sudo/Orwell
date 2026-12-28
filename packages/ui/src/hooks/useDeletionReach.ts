import { useEffect, useState } from "react"
import { useBridge } from "../App.js"

/** What "Erase the account from this device" reaches, before the person presses it (M-3). */
export interface DeletionState {
  /** `unknown` until the list of devices comes, and when it does not come. */
  reach: "last" | "one-of-many" | "unknown"
  /** This device can take a device off the account's list: it has the account key, and the server revokes. */
  mayChangeList: boolean
}

export function useDeletionReach(active: boolean): DeletionState {
  const bridge = useBridge()
  // A bridge with no pairing has one device per account.
  const [state, setState] = useState<DeletionState>({ reach: bridge.pairing === undefined ? "last" : "unknown", mayChangeList: false })
  useEffect(() => {
    const pairing = bridge.pairing
    if (!active || pairing === undefined) return
    let alive = true
    void Promise.all([pairing.devices().catch(() => null), pairing.status().catch(() => null)]).then(([devices, status]) => {
      if (!alive) return
      setState({
        reach: devices === null ? "unknown" : devices.length > 1 ? "one-of-many" : "last",
        mayChangeList: status?.temChaveDeConta === true && status.servidorRevoga === true,
      })
    })
    return () => {
      alive = false
    }
  }, [active, bridge])
  return state
}
