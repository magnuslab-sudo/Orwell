import { useEffect, useState } from "react"
import type { EnclaveBridge } from "../bridge.js"

/**
 * What happens to the community's Explore listing when `who` stops being an administrator:
 * `resign`, it can be published again under this account; `limit`, this account is at its
 * cap and the community leaves Explore; null, `who` did not sign it.
 *
 * One question for every way of taking an administrator out: the role in the person's menu,
 * in the profile and in the Members tab, expelling and banning (L-4, 1.4.20). Only the menu
 * and one of the two expel paths asked it before.
 */
export type SignerLeaves = "resign" | "limit" | null

export async function signerLeaves(bridge: EnclaveBridge, exploreOn: boolean, channel: string, who: string): Promise<SignerLeaves> {
  const explore = bridge.explore
  if (!exploreOn || !explore?.beforeRoleChange) return null
  const state = await explore.stateOf(channel).catch(() => null)
  if (!state || state.signer !== who || state.estado === "escondido") return null
  return (await explore.freeSlots().catch(() => 0)) > 0 ? "resign" : "limit"
}

/** The same answer, for a sheet that warns while it is open. */
export function useSignerLeaves(bridge: EnclaveBridge, exploreOn: boolean, channel: string, who: string): SignerLeaves {
  const [leaves, setLeaves] = useState<SignerLeaves>(null)
  useEffect(() => {
    let alive = true
    void signerLeaves(bridge, exploreOn, channel, who).then((answer) => {
      if (alive) setLeaves(answer)
    })
    return () => {
      alive = false
    }
  }, [bridge, channel, who, exploreOn])
  return leaves
}

/** Publish the listing under this account before `who` goes. Returns whether it was done. */
export async function resignListing(bridge: EnclaveBridge, leaves: SignerLeaves, channel: string, who: string): Promise<boolean> {
  return leaves === "resign" && (await bridge.explore?.beforeRoleChange?.(channel, who, [])) === "resigned"
}
