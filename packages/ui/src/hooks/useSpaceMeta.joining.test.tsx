import { describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { useSpaceMeta } from "./useSpaceMeta.js"
import type { EnclaveBridge } from "../bridge.js"
import type { ChatMessage } from "../types.js"

/**
 * The picture of a community right after joining it (1.4.21): the live
 * `space.meta` reaches the interface with the icon as `{ ref }`, its bytes
 * already in the media store. The list read only an inline icon, so it drew the
 * name with no picture until the app was opened again.
 */

const CHANNEL = "!c:s"
type Meta = { name: string; iconRef?: string; iconMini?: string; updatedAt: number }

function bridgeWith(vault: { meta: Meta | null }) {
  Object.defineProperty(URL, "createObjectURL", { value: vi.fn(() => "blob:icon"), configurable: true })
  return {
    channels: { meta: () => vault.meta },
    media: { bytes: vi.fn(async () => new Uint8Array([1, 2, 3])), trazer: vi.fn(async () => ({ ok: true })) },
    on: { media: () => () => {} },
  } as unknown as EnclaveBridge
}

function live(icon: object | undefined, updatedAt = 5): ChatMessage {
  return { channel: CHANNEL, seq: 1, sender: "@a:s", payload: { t: "space.meta", name: "Raiders", ...(icon ? { icon } : {}), updatedAt } } as unknown as ChatMessage
}

describe("the picture of a community right after joining", () => {
  it("is drawn from the reference a live banner carries, with nothing in the vault yet", async () => {
    const bridge = bridgeWith({ meta: null })
    const channels = [CHANNEL]
    const { result, rerender } = renderHook(({ messages }) => useSpaceMeta(bridge, channels, messages), { initialProps: { messages: [] as ChatMessage[] } })
    expect(result.current.spaceMeta.get(CHANNEL)).toBeUndefined()
    rerender({ messages: [live({ ref: "sha-joining-1" })] })
    await waitFor(() => expect(result.current.spaceMeta.get(CHANNEL)?.icon).toBe("blob:icon"))
    expect(result.current.spaceMeta.get(CHANNEL)).toMatchObject({ name: "Raiders", iconRef: "sha-joining-1" })
  })

  it("the same banner again, live, does not take away the picture the vault has", async () => {
    const bridge = bridgeWith({ meta: { name: "Raiders", iconRef: "sha-joining-2", iconMini: "sha-joining-2m", updatedAt: 5 } })
    const messages = [live({ ref: "sha-joining-2" })]
    const channels = [CHANNEL]
    const { result } = renderHook(() => useSpaceMeta(bridge, channels, messages))
    await waitFor(() => expect(result.current.spaceMeta.get(CHANNEL)?.icon).toBe("blob:icon"))
    expect(result.current.spaceMeta.get(CHANNEL)).toMatchObject({ iconRef: "sha-joining-2", iconMini: "sha-joining-2m" })
  })

  it("stays when the banner leaves the message list: the vault is read again", async () => {
    const vault: { meta: Meta | null } = { meta: null }
    const bridge = bridgeWith(vault)
    const channels = [CHANNEL]
    const { result, rerender } = renderHook(({ messages }) => useSpaceMeta(bridge, channels, messages), { initialProps: { messages: [live({ ref: "sha-joining-3" })] } })
    await waitFor(() => expect(result.current.spaceMeta.get(CHANNEL)?.icon).toBe("blob:icon"))
    vault.meta = { name: "Raiders", iconRef: "sha-joining-3", updatedAt: 5 }
    rerender({ messages: [] })
    await waitFor(() => expect(result.current.spaceMeta.get(CHANNEL)?.icon).toBe("blob:icon"))
  })

  it("a newer banner with no icon still takes the picture away", async () => {
    const bridge = bridgeWith({ meta: { name: "Raiders", iconRef: "sha-joining-4", updatedAt: 5 } })
    const messages = [live(undefined, 6)]
    const channels = [CHANNEL]
    const { result } = renderHook(() => useSpaceMeta(bridge, channels, messages))
    await waitFor(() => expect(result.current.spaceMeta.get(CHANNEL)?.name).toBe("Raiders"))
    expect(result.current.spaceMeta.get(CHANNEL)?.icon).toBeUndefined()
    expect(result.current.spaceMeta.get(CHANNEL)?.iconRef).toBeUndefined()
  })
})
