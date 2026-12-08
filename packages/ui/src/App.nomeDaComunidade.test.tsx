import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import type { ChatMessage } from "./types.js"
import { App } from "./App.js"
import { APRESENTADOS_KEY } from "./hooks/usePrefs.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * The community name never shows encoded (bug of 1.4.7, 8/12/2026).
 *
 * Seen by the owner: after a join by link, the list and the header showed
 * `s29fvyw6tsktd877sa…`, the opaque address, because the name (`space.meta`)
 * had not reached the newcomer. `labelFor` fell back to the address. Now:
 * "Loading the community name…" until the name arrives, then the name. The
 * initial in the icon does not come from the placeholder.
 */

afterEach(cleanup)

const EU = "@eu:casa.pt"
const CLUBE = moradaDeTeste("clube", "casa.pt")
const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")
/** The address as `shortName` writes it: what the screen showed. */
const CODIFICADO = CLUBE.replace(/^!/, "").split(":")[0] as string

let onConnection: ((payload: unknown) => void) | null = null
let onMessage: ((message: ChatMessage) => void) | null = null

function ponte(): EnclaveBridge {
  onConnection = null
  onMessage = null
  return {
    vault: {
      status: async () => ({ exists: true, supportsOsProtection: true }),
      unlock: async () => ({ ok: true }),
      create: async () => ({ ok: true }),
      lock: async () => ({ ok: true }),
      destroy: async () => ({ ok: true }),
    },
    identity: {
      load: async () => ({ address: EU, accountId: "eu" }),
      create: async () => ({ address: EU, accountId: "eu" }),
    },
    session: {
      connect: async () => ({ ok: true }),
      capabilities: async () => ["mls"],
      setVisible: async () => ({ ok: true }),
      commonRoom: async () => null,
    },
    channels: {
      list: async () => [CLUBE],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU],
      history: async () => [],
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      // The newcomer: the channel is here, its name is not.
      meta: () => null,
      rooms: () => [{ room: "", name: "general", category: "", kind: "text" as const, position: 0 }],
    },
    invites: {
      create: async () => "enclave://join/x/y#z",
      redeem: async () => ({ ok: true }),
      list: async () => [],
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: vi.fn().mockResolvedValue({ ok: true }),
      acceptFriend: vi.fn().mockResolvedValue({ ok: true }),
      declineFriend: vi.fn().mockResolvedValue({ ok: true }),
      unfriend: vi.fn().mockResolvedValue({ ok: true }),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      feedChannel: async () => MURAL_EU,
    },
    profile: {
      get: async () => ({ displayName: "Vera", donations: [] }),
      set: async () => ({ ok: true }),
      directory: async () => ({}),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    on: {
      message: (handler: (message: ChatMessage) => void) => {
        onMessage = handler
        return () => {
          onMessage = null
        }
      },
      epoch: () => () => {},
      status: () => () => {},
      connection: (handler: (payload: unknown) => void) => {
        onConnection = handler
        return () => {
          onConnection = null
        }
      },
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}

async function abrirOClube(): Promise<{ linha: HTMLElement; topo: HTMLElement }> {
  const user = userEvent.setup()
  render(<App bridge={ponte()} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await act(async () => {
    onConnection?.({ state: "online" })
    await Promise.resolve()
  })
  const linha = document.querySelector(".channel-row") as HTMLElement
  expect(linha).not.toBeNull()
  await user.click(linha.querySelector("button") as HTMLElement)
  return { linha: document.querySelector(".channel-row") as HTMLElement, topo: document.querySelector(".topbar") as HTMLElement }
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(APRESENTADOS_KEY, JSON.stringify([CLUBE]))
})

describe("o nome da comunidade nunca aparece codificado", () => {
  it("sem nome: «A carregar o nome da comunidade…» na lista e no cabeçalho, nunca a morada", async () => {
    const { linha, topo } = await abrirOClube()
    expect(document.body.textContent).not.toContain(CODIFICADO.slice(0, 12))
    expect(linha.textContent).toContain(strings.sidebar.nomeDaComunidadeACarregar)
    expect(topo.querySelector(".topbar-comunidade")?.textContent).toBe(strings.sidebar.nomeDaComunidadeACarregar)
    // The initial does not come from the placeholder, nor from the address.
    expect(linha.querySelector(".room-icon")?.textContent).toBe("#")
  })

  it("o nome chega depois: a lista e o cabeçalho mudam para o nome", async () => {
    const { topo } = await abrirOClube()
    await act(async () => {
      onMessage?.({ channel: CLUBE, seq: 7, sender: "@ana:casa.pt", payload: { t: "space.meta", name: "Clube", updatedAt: 10 } } as unknown as ChatMessage)
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    const linha = document.querySelector(".channel-row") as HTMLElement
    expect(linha.textContent).toContain("Clube")
    expect(linha.textContent).not.toContain(strings.sidebar.nomeDaComunidadeACarregar)
    expect(linha.querySelector(".room-icon")?.textContent).toBe("C")
    expect(topo.querySelector(".topbar-comunidade")?.textContent).toBe("Clube")
  })
})
