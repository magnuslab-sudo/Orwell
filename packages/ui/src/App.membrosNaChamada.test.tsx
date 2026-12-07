import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")

/**
 * The members column in a voice room (1.4.3, from the owner): on a wide screen
 * the right column with the people stays beside the call, as it does beside a
 * text room, in the call and out of it. "Show only the stage" takes the whole
 * window, so the column goes then. On a narrow screen (the phone) a voice room
 * stays the call alone: the column is a drawer there, and no drawer is mounted.
 *
 * The harness is the one of `App.janelaDaChamada.test.tsx`.
 */

vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)

let largo = false
const matchMediaOriginal = window.matchMedia
afterEach(() => {
  cleanup()
  entrar = vi.fn(async () => ({ ok: true }))
  largo = false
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

function ponte(): EnclaveBridge {
  onCallParticipants = null
  onCallActivity = null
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
        // The AFK room (1.4.6): a voice room marked AFK.
        { room: "ausentes", name: "ausentes", category: "", kind: "voice", position: 2, afk: true },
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
      connection: () => () => {},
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


/** The members column inside the voice room's main area. */
const coluna = (): Element | null => document.querySelector(".main.com-sala aside.members, .main aside.members")

/** Open the channel and the voice room, with `call.join` failing: the room without a call. */
async function salaSemChamada(): Promise<void> {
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
}

async function anaPartilhaOEcra(): Promise<void> {
  const ecra = { id: "ana-screen", getTracks: () => [], getVideoTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream
  await act(async () => {
    onCallParticipants?.({ participants: [{ address: ANA, connected: true, stream: null, video: false, screen: ecra, ecraOferecido: true }] })
    await Promise.resolve()
  })
}

describe("the members column in a voice room", () => {
  it("wide, in a call: the column is beside the call, with the people of the channel", async () => {
    ecraLargo()
    await comChamadaAberta()
    expect(document.querySelector("section.call.call-sala")).toBeTruthy()
    const aside = document.querySelector(".main.com-sala aside.members")
    expect(aside).toBeTruthy()
    expect(aside?.querySelectorAll(".member-row").length).toBe(2)
  })

  it("wide, with only the stage: the column goes, and comes back with the people", async () => {
    ecraLargo()
    await comChamadaAberta()
    await anaPartilhaOEcra()
    const botao = (): HTMLElement => screen.getByRole("button", { name: strings.call.soPalco })
    await act(async () => {
      botao().click()
      await Promise.resolve()
    })
    expect(document.querySelector(".app.so-palco")).toBeTruthy()
    expect(coluna()).toBeNull()

    await act(async () => {
      botao().click()
      await Promise.resolve()
    })
    expect(document.querySelector(".main.com-sala aside.members")).toBeTruthy()
  })

  it("wide, out of the call: the column is beside the way in", async () => {
    ecraLargo()
    await salaSemChamada()
    expect(document.querySelector("section.call")).toBeNull()
    expect(screen.getByText(strings.chat.voiceRoomNoText)).toBeTruthy()
    const aside = coluna()
    expect(aside).toBeTruthy()
    expect(aside?.querySelectorAll(".member-row").length).toBe(2)
  })

  it("narrow, in a call: no members column in the voice room", async () => {
    await comChamadaAberta()
    expect(document.querySelector("section.call.call-sala")).toBeTruthy()
    expect(coluna()).toBeNull()
  })

  it("narrow, out of the call: no members column in the voice room", async () => {
    await salaSemChamada()
    expect(screen.getByText(strings.chat.voiceRoomNoText)).toBeTruthy()
    expect(coluna()).toBeNull()
  })

  it("wide, in the AFK room: the column stays, as in the other voice rooms (1.4.6)", async () => {
    ecraLargo()
    await comChamadaAberta()
    await abrirSala(/ausentes/i)
    expect(screen.getAllByText(strings.salaAfk.semVozNemTexto).length).toBeGreaterThan(0)
    const aside = coluna()
    expect(aside).toBeTruthy()
    expect(aside?.querySelectorAll(".member-row").length).toBe(2)
  })

  it("wide, in the AFK room out of the call: the column stays (1.4.6)", async () => {
    ecraLargo()
    await salaSemChamada()
    await abrirSala(/ausentes/i)
    expect(screen.getAllByText(strings.salaAfk.semVozNemTexto).length).toBeGreaterThan(0)
    expect(coluna()?.querySelectorAll(".member-row").length).toBe(2)
  })

  it("narrow, in the AFK room: no members column, as in the other voice rooms", async () => {
    await comChamadaAberta()
    await abrirSala(/ausentes/i)
    expect(screen.getAllByText(strings.salaAfk.semVozNemTexto).length).toBeGreaterThan(0)
    expect(coluna()).toBeNull()
  })
})
