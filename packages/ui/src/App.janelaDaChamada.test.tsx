import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")

/**
 * The call window in the shell (visual phase).
 *
 * A voice room call shows when THAT room is open, and there it
 * takes the main area. In another room on the same channel, whoever shows it and plays
 * the sound is the "Connected · room" card in the sidebar (wide screen) or the
 * compact bar that floats (narrow). There is always one sound owner, and only one.
 */

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)

let largo = false
const matchMediaOriginal = window.matchMedia
afterEach(() => {
  cleanup()
  entrar = vi.fn(async () => ({ ok: true }))
  largo = false
  explore = false
  window.matchMedia = matchMediaOriginal
})

/** The `matchMedia` of jsdom does not exist: one that responds to the 840px breakpoint. */
function ecraLargo(): void {
  largo = true
  window.matchMedia = ((consulta: string) => ({
    matches: largo && consulta.includes("min-width: 841px"),
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const LAGAR = "!lagar:casa.pt"

let onCallParticipants: ((event: { participants: unknown[] }) => void) | null = null
/** Who is in voice where, from the channel's call announcements. */
let onCallActivity: ((event: { channel: string; from: string; joined: boolean; room: string }) => void) | null = null
/** `call.join` for this run. A test that needs a voice room without a call makes it fail. */
let entrar: ReturnType<typeof vi.fn> = vi.fn(async () => ({ ok: true }))
/** The `leave` of the bridge for this run: navigating can never call it. */
let sair: ReturnType<typeof vi.fn> = vi.fn()
/** Whether this server has Explore. */
let explore = false

function ponte(): EnclaveBridge {
  onCallParticipants = null
  onCallActivity = null
  return {
    ...(explore
      ? {
          explore: {
            available: async () => true,
            index: async () => ({ listings: [], rejected: 0 }),
            join: async () => "",
            canManage: async () => false,
            stateOf: async () => null,
            freeSlots: async () => 4,
          },
        }
      : {}),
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
    },
    channels: {
      list: async () => [LAGAR],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      history: async () => [],
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      /* A voice room and a text one: the minimum pair for the Discord-like window. */
      rooms: () => [
        { room: "voz", name: "voz", category: "", kind: "voice", position: 0 },
        { room: "conversa", name: "conversa", category: "", kind: "text", position: 1 },
      ],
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
      message: () => () => {},
      epoch: () => () => {},
      status: () => () => {},
      connection: (listen: (payload: unknown) => void) => {
        // Explore is asked for once online.
        if (explore) setTimeout(() => act(() => listen({ state: "online" })), 0)
        return () => {}
      },
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: (handler: never) => {
        onCallActivity = handler as never
        return () => {}
      },
    },
    call: {
      on: (nome: string, handler: (event: never) => void) => {
        if (nome === "participants") onCallParticipants = handler as never
        return () => {}
      },
      setMuted: () => {},
      setCameraOff: () => {},
      join: entrar,
      leave: (sair = vi.fn(async () => ({ ok: true }))),
      tectoDePartilha: 6,
      podePartilharEcra: false,
    },
  } as unknown as EnclaveBridge
}

/** Click a room in the sidebar, by name. */
async function abrirSala(nome: RegExp): Promise<void> {
  const linha = [...document.querySelectorAll<HTMLElement>(".room-row")].find((row) => nome.test(row.textContent ?? ""))
  await act(async () => {
    ;(linha?.querySelector("button") ?? linha)?.click()
    await Promise.resolve()
  })
}

/** Open the channel, join the voice room, and put Ana talking there. */
async function comChamadaAberta(): Promise<void> {
  render(<App bridge={ponte()} />)
  await screen.findByRole("button", { name: strings.rail.chat })

  const canal = [...document.querySelectorAll(".channel-row")].find((row) => /lagar/.test(row.textContent ?? ""))
  await act(async () => {
    ;(canal?.querySelector("button") as HTMLElement).click()
    await Promise.resolve()
  })

  await abrirSala(/voz/i)
  await act(async () => {
    onCallParticipants?.({ participants: [{ address: ANA, connected: true, stream: null, video: false }] })
    await Promise.resolve()
  })
}


/** How many sound owners are there: the panel (`.call-video`) and the docks (`.call-dock-audio`). */
const donosDoSom = (): number => document.querySelectorAll(".call-video, .call-dock-audio").length

describe("a janela da chamada na concha", () => {
  it("na sala de voz, a chamada ocupa a área principal e esconde a conversa", async () => {
    await comChamadaAberta()
    expect(document.querySelector("section.call.call-sala")).toBeTruthy()
    expect(document.querySelector(".main.com-sala")).toBeTruthy()
    expect(donosDoSom()).toBe(1)
  })

  it("noutra sala, a chamada sai da área principal e a doca toca o som", async () => {
    await comChamadaAberta()
    await abrirSala(/conversa/i)
    expect(document.querySelector("section.call")).toBeNull()
    expect(document.querySelector(".call-dock:not(.lateral) .call-dock-audio")).toBeTruthy()
    expect(donosDoSom()).toBe(1)
  })

  it("em ecrã largo é o cartão da barra lateral, sempre à vista e com som só fora da sala", async () => {
    ecraLargo()
    await comChamadaAberta()
    const lateral = (): Element | null => document.querySelector(".sidebar .call-dock.lateral")
    expect(lateral()).toBeTruthy()
    expect(lateral()?.querySelector(".call-dock-audio")).toBeNull()
    expect(donosDoSom()).toBe(1)

    await abrirSala(/conversa/i)
    expect(lateral()?.querySelector(".call-dock-audio")).toBeTruthy()
    expect(document.querySelector(".call-dock:not(.lateral)")).toBeNull()
    expect(donosDoSom()).toBe(1)

    // Going back via the dock takes you to the ROOM of the call.
    await act(async () => {
      screen.getByRole("button", { name: strings.callDock.back }).click()
      await Promise.resolve()
    })
    expect(document.querySelector("section.call.call-sala")).toBeTruthy()
  })

  /*
    Bug in 0.8.0, as reported: "when users navigate to settings, the
    call disappears". Open Settings with the call live: the call does not
    end, the sound continues with one owner, and the call card is there.
  */
  it.each([
    ["estreito", false],
    ["largo", true],
  ])("em ecrã %s, abrir Configurações não larga a chamada nem o som", async (_nome, largoAqui) => {
    if (largoAqui) ecraLargo()
    await comChamadaAberta()
    await act(async () => {
      screen.getByRole("button", { name: strings.rail.settings }).click()
      await Promise.resolve()
    })
    expect(document.querySelector("section.call")).toBeNull()
    expect(sair).not.toHaveBeenCalled()
    expect(donosDoSom()).toBe(1)
    // Ana still has somewhere to tap: our box and hers.
    expect(document.querySelectorAll(".call-dock-audio video")).toHaveLength(2)
    const cartao = document.querySelector(largoAqui ? ".sidebar .call-dock.lateral" : ".call-dock:not(.lateral)")
    expect(cartao).toBeTruthy()

    // And the card takes you back to the call room.
    await act(async () => {
      screen.getByRole("button", { name: strings.callDock.back }).click()
      await Promise.resolve()
    })
    expect(document.querySelector("section.call.call-sala")).toBeTruthy()
    expect(donosDoSom()).toBe(1)
  })
})

/**
 * The Marketplace and Explore have no channel column, and on a wide screen no dock was mounted
 * there: nobody played the sound. Every destination of the rail has one sound owner.
 */
describe("the call keeps its sound in every tab", () => {
  const TABS = ["people", "marketplace", "exploreCommunities", "social", "profile", "settings", "chat"] as const
  it.each([
    ["narrow", false],
    ["wide", true],
  ])("on a %s screen", async (_name, wide) => {
    if (wide) ecraLargo()
    explore = true
    await comChamadaAberta()
    for (const tab of TABS) {
      const button = await screen.findByRole("button", { name: strings.rail[tab] })
      await act(async () => {
        button.click()
        await new Promise((r) => setTimeout(r, 30))
      })
      expect(donosDoSom(), tab).toBe(1)
    }
    expect(sair).not.toHaveBeenCalled()
  })
})

/**
 * Voice rooms are voice only, text rooms are text only.
 * A direct conversation keeps both: its text and its call.
 */
describe("one kind of room, one kind of talk", () => {
  /** jsdom has no `MediaStream`: a screen stream is what the stage reads from it. */
  const screenStream = (): MediaStream =>
    ({ id: "ana-screen", getTracks: () => [], getVideoTracks: () => [], getAudioTracks: () => [] }) as unknown as MediaStream

  async function annaSharesHerScreen(): Promise<void> {
    await act(async () => {
      onCallParticipants?.({
        participants: [{ address: ANA, connected: true, stream: null, video: false, screen: screenStream(), ecraOferecido: true }],
      })
      await Promise.resolve()
    })
  }

  it("the call in a voice room has no room chat, no separate window, and no text box", async () => {
    await comChamadaAberta()
    expect(document.querySelector("section.call.call-sala")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /room chat/i })).toBeNull()
    expect(screen.queryByRole("button", { name: /open in a window/i })).toBeNull()
    expect(document.querySelector("form.chat-composer")).toBeNull()
    expect(document.querySelector(".timeline")).toBeNull()
  })

  it("a voice room with no call offers the call, never text", async () => {
    entrar = vi.fn(async () => {
      throw new Error("no call")
    })
    render(<App bridge={ponte()} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    const canal = [...document.querySelectorAll(".channel-row")].find((row) => /lagar/.test(row.textContent ?? ""))
    await act(async () => {
      ;(canal?.querySelector("button") as HTMLElement).click()
      await Promise.resolve()
    })
    await abrirSala(/voz/i)
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.querySelector("section.call")).toBeNull()
    expect(document.querySelector("form.chat-composer")).toBeNull()
    expect(document.querySelector(".timeline")).toBeNull()
    expect(screen.getByText(strings.chat.voiceRoomNoText)).toBeTruthy()

    entrar.mockImplementation(async () => ({ ok: true }))
    await act(async () => {
      screen.getByRole("button", { name: strings.chat.voiceRoomJoin }).click()
      await Promise.resolve()
    })
    expect(entrar).toHaveBeenLastCalledWith(LAGAR, { room: "voz" })
  })

  it("a text room offers no voice: no join band, even with a call in the channel", async () => {
    render(<App bridge={ponte()} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    const canal = [...document.querySelectorAll(".channel-row")].find((row) => /lagar/.test(row.textContent ?? ""))
    await act(async () => {
      ;(canal?.querySelector("button") as HTMLElement).click()
      await Promise.resolve()
    })
    await abrirSala(/conversa/i)
    await act(async () => {
      onCallActivity?.({ channel: LAGAR, room: "voz", from: ANA, joined: true })
      await Promise.resolve()
    })
    expect(document.querySelector("form.chat-composer")).toBeTruthy()
    expect(document.querySelector(".call-invite")).toBeNull()
    expect(screen.queryByRole("button", { name: strings.chat.joinCall })).toBeNull()
    expect(screen.queryByRole("button", { name: strings.chat.call })).toBeNull()
    expect(screen.queryByRole("button", { name: strings.chat.video })).toBeNull()
  })

  it('"Show only the stage" leaves only the shared screen, and the same button brings the people back', async () => {
    await comChamadaAberta()
    // Nothing on stage: no button that would do nothing.
    expect(screen.queryByRole("button", { name: strings.call.soPalco })).toBeNull()

    await annaSharesHerScreen()
    const button = (): HTMLElement => screen.getByRole("button", { name: strings.call.soPalco })
    expect(document.querySelector(".call-people")).toBeTruthy()
    expect(button().getAttribute("aria-pressed")).toBe("false")

    await act(async () => {
      button().click()
      await Promise.resolve()
    })
    expect(button().getAttribute("aria-pressed")).toBe("true")
    expect(document.querySelector(".call-corpo.so-palco .call-foco")).toBeTruthy()
    expect(document.querySelector(".call-people")).toBeNull()
    expect(document.querySelector(".app.so-palco")).toBeTruthy()

    await act(async () => {
      button().click()
      await Promise.resolve()
    })
    expect(button().getAttribute("aria-pressed")).toBe("false")
    expect(document.querySelector(".call-people")).toBeTruthy()
    expect(document.querySelector(".call-corpo.so-palco")).toBeNull()
    expect(document.querySelector(".app.so-palco")).toBeNull()
  })

  it("Esc, or the end of the share, gives the people back", async () => {
    await comChamadaAberta()
    await annaSharesHerScreen()
    await act(async () => {
      screen.getByRole("button", { name: strings.call.soPalco }).click()
      await Promise.resolve()
    })
    fireEvent.keyDown(window, { key: "Escape" })
    expect(document.querySelector(".call-people")).toBeTruthy()
    expect(document.querySelector(".app.so-palco")).toBeNull()

    await act(async () => {
      screen.getByRole("button", { name: strings.call.soPalco }).click()
      await Promise.resolve()
    })
    await act(async () => {
      onCallParticipants?.({ participants: [{ address: ANA, connected: true, stream: null, video: false }] })
      await Promise.resolve()
    })
    expect(document.querySelector(".call-people")).toBeTruthy()
    expect(document.querySelector(".app.so-palco")).toBeNull()
    expect(screen.queryByRole("button", { name: strings.call.soPalco })).toBeNull()
  })
})
