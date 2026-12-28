import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { App } from "./App.js"
import { iconSource, iconAlreadySynced, markIconSynced } from "./lib/exploreIcon.js"
import { strings } from "./strings.js"
import { shellBench } from "./testes/shellBench.js"

/**
 * The listing's icon follows the community's icon (1.4.18). The app never sent an icon to
 * Explore. Now, for a public community this account manages, the app hands the icon it holds
 * to the core at each start and at each change of the icon, once per icon and per device.
 */

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const LAGAR = "!lagar:casa.pt"
const EU = "@eu:casa.pt"
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

type Meta = { name: string; icon?: string; iconRef?: string; updatedAt: number } | null

async function abrir(
  meta: Meta,
  listada = true,
  media?: (sha: string) => Promise<Uint8Array | null>,
  resposta: "updated" | "same" | "none" = "updated",
): Promise<ReturnType<typeof vi.fn>> {
  const syncIcon = vi.fn(async () => resposta)
  const { bridge } = shellBench({ channels: [LAGAR], history: async () => [], channelReads: { meta: () => meta } })
  if (media) (bridge as { media?: unknown }).media = { ...(bridge.media ?? {}), bytes: media }
  ;(bridge as { explore?: unknown }).explore = {
    available: async () => true,
    index: async () => ({ listings: [], rejected: 0 }),
    join: async () => "",
    canManage: async () => true,
    stateOf: async () => null,
    freeSlots: async () => 4,
    publish: async () => ({ ok: true }),
    withdraw: async () => ({ ok: true }),
    linkCreate: async () => "",
    linkJoin: async () => "",
    linkRevoke: async () => ({ ok: true }),
    links: async () => [],
    report: async () => ({ ok: true }),
    listedStates: async () => (listada ? { [LAGAR]: { estado: "visivel", signer: EU, publicadoEm: 1 } } : {}),
    syncIcon,
  }
  ;(bridge.on as { connection: unknown }).connection = (h: (e: { state: string }) => void) => {
    setTimeout(() => h({ state: "online" }), 0)
    return () => {}
  }
  render(<App bridge={bridge} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  return syncIcon
}

/** Long enough for the connection, the listed states and the effect that follows them. */
const assentar = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 300))

describe("Explore: the listing's icon follows the community's icon", () => {
  it("a public community this account manages: its icon goes to the listing once, and the device remembers it", async () => {
    const meta = { name: "Lagar", icon: PNG, updatedAt: 1 }
    const syncIcon = await abrir(meta)
    await waitFor(() => expect(syncIcon).toHaveBeenCalledWith(LAGAR, PNG))
    await waitFor(() => expect(iconAlreadySynced(EU, LAGAR, iconSource(meta))).toBe(true))
    await assentar()
    expect(syncIcon).toHaveBeenCalledTimes(1)
  })

  it("an icon from the media store goes with its own bytes, the same as the inline form, never its thumbnail drawn again", async () => {
    const bytes = Uint8Array.from(atob(PNG.split(",")[1]!), (c) => c.charCodeAt(0))
    const pedidos: string[] = []
    const syncIcon = await abrir({ name: "Lagar", icon: "blob:http://localhost/miniatura", iconRef: "sha-do-icone", updatedAt: 1 }, true, async (sha) => {
      pedidos.push(sha)
      return sha === "sha-do-icone" ? bytes : null
    })
    await waitFor(() => expect(syncIcon).toHaveBeenCalledWith(LAGAR, PNG))
    expect(pedidos).toEqual(["sha-do-icone"])
    await assentar()
    expect(syncIcon).toHaveBeenCalledTimes(1)
  })

  it("a public community with no icon: the listing is told so", async () => {
    const syncIcon = await abrir({ name: "Lagar", updatedAt: 1 })
    await waitFor(() => expect(syncIcon).toHaveBeenCalledWith(LAGAR, null))
  })

  it("nothing is sent before the banner is read, while the icon's bytes are arriving, for a private community, or twice for the same icon", async () => {
    const semBanner = await abrir(null)
    await assentar()
    expect(semBanner).not.toHaveBeenCalled()
    cleanup()

    const aChegar = await abrir({ name: "Lagar", iconRef: "ref-do-icone", updatedAt: 1 })
    await assentar()
    expect(aChegar).not.toHaveBeenCalled()
    cleanup()

    const privada = await abrir({ name: "Lagar", icon: PNG, updatedAt: 1 }, false)
    await assentar()
    expect(privada).not.toHaveBeenCalled()
    cleanup()

    markIconSynced(EU, LAGAR, iconSource({ icon: PNG }))
    const jaFeito = await abrir({ name: "Lagar", icon: PNG, updatedAt: 1 })
    await assentar()
    expect(jaFeito).not.toHaveBeenCalled()
  })

  it("an answer that sent nothing this account could send is not remembered: the next start asks again", async () => {
    const meta = { name: "Lagar", icon: PNG, updatedAt: 1 }
    const primeira = await abrir(meta, true, undefined, "none")
    await waitFor(() => expect(primeira).toHaveBeenCalledWith(LAGAR, PNG))
    await assentar()
    expect(iconAlreadySynced(EU, LAGAR, iconSource(meta))).toBe(false)
    expect(primeira).toHaveBeenCalledTimes(1)
    cleanup()

    const segunda = await abrir(meta, true, undefined, "same")
    await waitFor(() => expect(segunda).toHaveBeenCalledWith(LAGAR, PNG))
    await waitFor(() => expect(iconAlreadySynced(EU, LAGAR, iconSource(meta))).toBe(true))
  })

  it("a device that 1.4.19 marked asks once more: its mark may stand for an answer that sent nothing", async () => {
    const meta = { name: "Lagar", icon: PNG, updatedAt: 1 }
    localStorage.setItem(`orwell.explore.iconSynced:${EU}`, JSON.stringify({ [LAGAR]: iconSource(meta) }))
    const syncIcon = await abrir(meta)
    await waitFor(() => expect(syncIcon).toHaveBeenCalledWith(LAGAR, PNG))
    // Its old mark goes with the new one.
    await waitFor(() => expect(localStorage.getItem(`orwell.explore.iconSynced:${EU}`)).toBeNull())
    expect(iconAlreadySynced(EU, LAGAR, iconSource(meta))).toBe(true)
  })
})
