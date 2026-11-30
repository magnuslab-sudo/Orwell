import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { CorpoDoBug } from "@enclave/protocol"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { ErrorBoundary } from "./components/ErrorBoundary.js"
import { strings } from "./strings.js"
import { forgetCrashSignal, simulateNextStart, type CrashSignal } from "./lib/crashSignal.js"
import { esquecerFalhas } from "./lib/falhas.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * The automatic crash signal, wired in the App (23/11/2026): the mark of the
 * page at start, its phase, the signal of the last page sent once the vault is
 * open and the session online, and the boundary that showed the card.
 */

const EU = "@eu:casa.pt"
const LAGAR = "!lagar:casa.pt"

type Estado = "offline" | "connecting" | "online" | "reconnecting"

interface Controlo {
  emitir: ((estado: Estado) => void) | null
  ouvintes: Set<(evento: { canais: string[] }) => void>
  ligar: { resolver: () => void; rejeitar: (erro: Error) => void } | null
  /** What `session.profileSendStats()` returns now, in the client core's shape. */
  perfis?: { since: number; byReason: Record<string, { count: number; bytes: number }> }
}

function ponte(ligacao: Controlo, list: ReturnType<typeof vi.fn>, enviar: ReturnType<typeof vi.fn>): EnclaveBridge {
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
      // Settles when the test says, like a catch-up still running: the state comes by event.
      connect: () =>
        new Promise<void>((resolver, rejeitar) => {
          ligacao.ligar = { resolver, rejeitar }
        }),
      capabilities: async () => ["mls"],
      setVisible: async () => ({ ok: true }),
      profileSendStats: () => ligacao.perfis ?? perfisEnviados(0),
    },
    channels: {
      list,
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: async () => ({ ok: true }),
      declineChannelInvite: async () => ({ ok: true }),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU],
      history: async () => [],
      forget: async () => ({ ok: true }),
      leave: async () => ({ ok: true }),
      safetyNumber: async () => null,
    },
    invites: {
      create: async () => "enclave://join/x/y#z",
      redeem: async () => ({ ok: true }),
      list: async () => [],
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: async () => ({ ok: true }),
      acceptFriend: async () => ({ ok: true }),
      declineFriend: async () => ({ ok: true }),
      unfriend: async () => ({ ok: true }),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      feedChannel: async () => moradaDeTeste("mural eu", "casa.pt"),
    },
    profile: {
      get: async () => ({ displayName: "Vera", donations: [] }),
      set: async () => ({ ok: true }),
      directory: async () => ({}),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    bugs: { plataforma: "web", suportado: async () => true, enviar },
    on: {
      message: () => () => {},
      epoch: () => () => {},
      status: () => () => {},
      connection: (handler: (raw: unknown) => void) => {
        ligacao.emitir = (state) => handler({ state })
        return () => {
          ligacao.emitir = null
        }
      },
      channels: () => () => {},
      // Several listen (the opening, the crash signal's phase, the chat screen), like the core's emitter.
      recuperacao: (handler: (evento: { canais: string[] }) => void) => {
        ligacao.ouvintes.add(handler)
        return () => {
          ligacao.ouvintes.delete(handler)
        }
      },
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}


function perfisEnviados(since: number, joined = 0, bytes = 0): NonNullable<Controlo["perfis"]> {
  const zero = { count: 0, bytes: 0 }
  return { since, byReason: { joined: { count: joined, bytes }, changed: zero, newcomer: zero, request: zero, repair: zero } }
}

async function arrancar(): Promise<{ enviar: ReturnType<typeof vi.fn>; online: () => Promise<void>; ligacao: Controlo }> {
  const ligacao: Controlo = { emitir: null, ouvintes: new Set(), ligar: null }
  const list = vi.fn(async () => [LAGAR])
  const enviar = vi.fn(async (_corpo: CorpoDoBug) => ({ ok: true as const }))
  render(<App bridge={ponte(ligacao, list, enviar)} />)
  for (let i = 0; i < 50 && list.mock.calls.length === 0; i++) await act(async () => {})
  return {
    enviar,
    ligacao,
    online: async () => {
      await act(async () => {
        ligacao.emitir?.("online")
        ligacao.ligar?.resolver()
      })
      for (let i = 0; i < 5; i++) await act(async () => {})
    },
  }
}

function marca(): { phase: string; visible: boolean } | null {
  const texto = sessionStorage.getItem("orwell.exitMark")
  return texto ? (JSON.parse(texto) as { phase: string; visible: boolean }) : null
}

describe("the crash signal in the App", () => {
  beforeEach(() => {
    forgetCrashSignal()
    esquecerFalhas()
  })
  afterEach(() => {
    cleanup()
    forgetCrashSignal()
    esquecerFalhas()
  })

  it("the rail has Report a bug right above the settings gear, and it opens the report", async () => {
    const { online } = await arrancar()
    await online()
    const botao = await screen.findByRole("button", { name: strings.comunicarErro.botao })
    const engrenagem = screen.getByRole("button", { name: strings.rail.settings })
    expect(botao.closest("nav")).toBe(engrenagem.closest("nav"))
    expect(botao.nextElementSibling).toBe(engrenagem)
    await act(async () => botao.click())
    expect(screen.getByRole("heading", { name: strings.comunicarErro.titulo })).toBeTruthy()
  })

  it("writes the mark at start and follows the phase up to idle", async () => {
    const { online } = await arrancar()
    expect(marca()).not.toBeNull()
    expect(["seed", "connect"]).toContain(marca()!.phase)
    await online()
    expect(marca()!.phase).toBe("idle")
    window.dispatchEvent(new Event("pagehide"))
    expect(marca()).toBeNull()
  })

  it("the last page died: one signal, contact off, once the session is online", async () => {
    sessionStorage.setItem(
      "orwell.exitMark",
      JSON.stringify({ v: 1, build: "1.3.29", at: Date.now() - 60_000, phase: "catch-up", visible: true, counters: { channels: 12, entries: 900 } }),
    )
    const { enviar, online } = await arrancar()
    expect(enviar).not.toHaveBeenCalled()
    await online()
    expect(enviar).toHaveBeenCalledTimes(1)
    const corpo = enviar.mock.calls[0]![0] as CorpoDoBug
    expect(corpo.contacto).toBe(false)
    const signal = JSON.parse(corpo.descricao.split("\n")[1]!) as CrashSignal
    expect(signal).toMatchObject({ source: "unclean-exit", phase: "catch-up", visible: true, version: "1.3.29", counters: { channels: 12, entries: 900 } })
  })

  it("the mark carries the session's profile counts, and keeps them across a reconnect", async () => {
    const { online, ligacao } = await arrancar()
    ligacao.perfis = perfisEnviados(1_000, 110, 7_500_000)
    await online()
    // The socket drops: the mark is written before the next connect() starts the counts again.
    await act(async () => ligacao.emitir?.("reconnecting"))
    const antes = JSON.parse(sessionStorage.getItem("orwell.exitMark")!) as { counters: { profilesSent?: unknown }; platform: string }
    expect(antes.counters.profilesSent).toEqual({ joined: { count: 110, bytes: 7_500_000 } })
    expect(antes.platform).toBe("desktop")
    ligacao.perfis = perfisEnviados(2_000, 2, 100)
    await act(async () => ligacao.emitir?.("connecting"))
    await online()
    await act(async () => ligacao.emitir?.("offline"))
    const depois = JSON.parse(sessionStorage.getItem("orwell.exitMark")!) as { counters: { profilesSent?: unknown } }
    expect(depois.counters.profilesSent).toEqual({ joined: { count: 112, bytes: 7_500_100 } })
  })

  it("a clean last page: nothing is sent", async () => {
    const { enviar, online } = await arrancar()
    await online()
    expect(enviar).not.toHaveBeenCalled()
  })

  it("the inner boundary says inner, the outer says outer", () => {
    const Rebenta = (): never => {
      throw new TypeError("Cannot read properties of null (reading 'x')")
    }
    const erro = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      for (const boundary of ["inner", "outer"] as const) {
        simulateNextStart()
        render(
          <ErrorBoundary boundary={boundary}>
            <Rebenta />
          </ErrorBoundary>,
        )
        expect(screen.getByRole("heading", { name: strings.errors.crashTitle })).toBeTruthy()
        const pendente = JSON.parse(localStorage.getItem("orwell.crashSignal.pending")!) as CrashSignal
        expect(pendente).toMatchObject({ source: "screen-crash", boundary, error: "TypeError", phrase: "Cannot read properties of null" })
        cleanup()
        esquecerFalhas()
      }
    } finally {
      erro.mockRestore()
    }
  })
})
