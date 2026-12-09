import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ExploreBridge, ExploreState } from "../../bridge.js"
import { strings } from "../../strings.js"
import { SeccaoConvites } from "./SeccaoConvites.js"

afterEach(cleanup)

function ponte(extra: Partial<ExploreBridge> = {}): ExploreBridge {
  return {
    available: async () => true,
    index: async () => ({ listings: [], rejected: 0 }),
    join: async () => "",
    canManage: async () => true,
    stateOf: async () => null,
    freeSlots: async () => 3,
    publish: vi.fn(async () => ({ ok: true })),
    withdraw: vi.fn(async () => ({ ok: true })),
    linkCreate: vi.fn(async () => "https://orwell.example/l/%21c#abc.def"),
    linkJoin: async () => "",
    linkRevoke: vi.fn(async () => ({ ok: true })),
    links: async () => [],
    report: async () => ({ ok: true }),
    ...extra,
  }
}

async function abrir(explore: ExploreBridge, exploreOn = true): Promise<void> {
  await act(async () => {
    render(<SeccaoConvites channel="!c:x" explore={explore} exploreOn={exploreOn} description="Sobre café" />)
  })
}

const texto = () => strings.explore

describe("the Invites tab: invite links and Explore (T57-T60, L-T25)", () => {
  it("T57: nothing for someone who may not manage the community", async () => {
    await abrir(ponte({ canManage: async () => false }))
    expect(screen.queryByText(texto().linksTitle)).toBeNull()
    expect(screen.queryByText(texto().toggle)).toBeNull()
  })

  it("L-T25: creates a link and shows it to copy", async () => {
    const explore = ponte()
    await abrir(explore)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().linkCreate }))
    })
    // The warning is on screen before and after the link is made (point 6 of the Explore plan).
    expect(screen.getByText(texto().membersVisible)).toBeTruthy()
    expect(explore.linkCreate).toHaveBeenCalledWith("!c:x")
    expect((screen.getByRole("textbox", { name: texto().linksTitle }) as HTMLInputElement).value).toContain("/l/")
  })

  it("T58: turning on always opens the confirmation with the privacy text; Cancel publishes nothing; confirming publishes the description", async () => {
    const explore = ponte()
    await abrir(explore)
    expect(screen.getByText(texto().statePrivate)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    expect(screen.getByText(texto().privacy)).toBeTruthy()
    expect(texto().privacy).toContain(texto().membersVisible.replace(/\.$/, ""))
    expect(texto().privacy).not.toMatch(/Nobody sees who the members are|Ninguém vê quem são os membros/)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().cancel }))
    })
    expect(explore.publish).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().makePublic }))
    })
    expect(explore.publish).toHaveBeenCalledWith("!c:x", { description: "Sobre café" })
  })

  it("T59: the slots line; at the limit the switch is disabled with the 373 sentence", async () => {
    await abrir(ponte())
    expect(screen.getByText(texto().slots(1))).toBeTruthy()
    cleanup()
    await abrir(ponte({ freeSlots: async () => 0 }))
    expect((screen.getByRole("switch", { name: texto().toggle }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText(/373/)).toBeTruthy()
  })

  it("T60: turning off asks once and withdraws; hidden and contested states have their text", async () => {
    const publico: ExploreState = { estado: "visivel", signer: "@a:x", publicadoEm: Date.UTC(2026, 11, 8) }
    const explore = ponte({ stateOf: async () => publico })
    await abrir(explore)
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: texto().toggle }))
    })
    expect(screen.getByText(texto().removeConfirm)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: texto().remove }))
    })
    expect(explore.withdraw).toHaveBeenCalledWith("!c:x")
    cleanup()
    await abrir(ponte({ stateOf: async () => ({ ...publico, estado: "escondido" }) }))
    expect(screen.getByText(texto().stateHidden)).toBeTruthy()
    cleanup()
    await abrir(ponte({ stateOf: async () => ({ ...publico, estado: "contestado" }) }))
    expect(screen.getByText(texto().stateContested)).toBeTruthy()
  })

  it("without Explore on the server, only the invite links", async () => {
    await abrir(ponte(), false)
    expect(screen.getByText(texto().linksTitle)).toBeTruthy()
    expect(screen.queryByText(texto().toggle)).toBeNull()
  })
})
