import { describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { useSpaceMeta } from "./useSpaceMeta.js"
import type { EnclaveBridge } from "../bridge.js"

/**
 * A channel icon whose blob left the store (fix of 30/11/2026, "channel 7340
 * has no picture"). The list shows the fallback, asks the core once for the
 * icon (a sibling device has it), and draws it when it arrives.
 */

type AoMedia = (evento: { sha: string; estado: string }) => void

function ponte(bytes: (sha: string) => Promise<Uint8Array | null>, trazer: (id: { sha: string }) => Promise<{ ok: boolean }>) {
  let aoMedia: AoMedia | null = null
  const bridge = {
    channels: { meta: (channel: string) => (channel === "!c:s" ? { name: "7340", iconRef: "sha-icone", updatedAt: 1 } : null) },
    media: { bytes, trazer },
    on: {
      media: (ouvinte: AoMedia) => {
        aoMedia = ouvinte
        return () => {
          aoMedia = null
        }
      },
    },
  } as unknown as EnclaveBridge
  return { bridge, chegou: (sha: string) => aoMedia?.({ sha, estado: "chegou" }) }
}

describe("a channel icon missing from the store", () => {
  it("shows the fallback, asks for it once, and draws it when it arrives", async () => {
    const url = vi.fn(() => "blob:icone")
    Object.defineProperty(URL, "createObjectURL", { value: url, configurable: true })
    let presente = false
    const bytes = vi.fn(async () => (presente ? new Uint8Array([1, 2, 3]) : null))
    const trazer = vi.fn(async () => ({ ok: true }))
    const { bridge, chegou } = ponte(bytes, trazer)

    const { result, rerender } = renderHook(() => useSpaceMeta(bridge, ["!c:s"], []))
    await waitFor(() => expect(trazer).toHaveBeenCalledWith({ sha: "sha-icone" }))
    // The fallback: no icon drawn yet.
    expect(result.current.spaceMeta.get("!c:s")?.icon).toBeUndefined()

    rerender()
    expect(trazer).toHaveBeenCalledTimes(1)

    presente = true
    act(() => chegou("sha-icone"))
    await waitFor(() => expect(result.current.spaceMeta.get("!c:s")?.icon).toBeDefined())
    expect(trazer).toHaveBeenCalledTimes(1)
  })
})
