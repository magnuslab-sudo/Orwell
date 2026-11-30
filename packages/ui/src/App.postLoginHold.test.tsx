import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { POST_LOGIN_CAP_MS, postLoginHold } from "./hooks/usePostLoginHold.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * The opening stays after entering while the catch-up runs, so the open room
 * opens complete (founder decision, 23/11/2026). It is a cap, never a fixed
 * delay: it leaves as soon as the open room is caught up (or the whole
 * `connect()` resolves), at `POST_LOGIN_CAP_MS` at the latest, and it does not
 * hold at all without a network. The remembered session (the silent unlock) is
 * the entry measured here: it is the one that enters before the connection.
 */

const EU = "@eu:casa.pt"
const LAGAR = "!lagar:casa.pt"
const ADEGA = "!adega:casa.pt"

type Estado = "offline" | "connecting" | "online" | "reconnecting"

interface Controlo {
  emitir: ((estado: Estado) => void) | null
  ouvintes: Set<(evento: { canais: string[] }) => void>
  ligar: { resolver: () => void; rejeitar: (erro: Error) => void } | null
}

function ponte(ligacao: Controlo, list: ReturnType<typeof vi.fn>): EnclaveBridge {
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

/** The layout is on screen: the rail's Chat button only exists in it. */
function layoutAberto(): boolean {
  return screen.queryByRole("button", { name: strings.rail.chat }) !== null
}

function aberturaNoEcra(): boolean {
  return document.querySelector(".gate .abertura") !== null
}

async function avancar(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** Render and run until the gate has entered (`enter` reads the channel list). Time spent here: none. */
async function entrar(): Promise<{
  emitir: (estado: Estado) => void
  recuperar: (canais: string[]) => void
  ligado: () => Promise<void>
  falhou: () => Promise<void>
}> {
  const ligacao: Controlo = { emitir: null, ouvintes: new Set(), ligar: null }
  const list = vi.fn(async () => [LAGAR, ADEGA])
  render(<App bridge={ponte(ligacao, list)} />)
  for (let i = 0; i < 50 && list.mock.calls.length === 0; i++) await avancar(0)
  expect(list).toHaveBeenCalled()
  // The open room is the first channel of the list.
  await avancar(0)
  return {
    emitir: (estado) =>
      act(() => {
        ligacao.emitir?.(estado)
      }),
    recuperar: (canais) =>
      act(() => {
        for (const ouvinte of ligacao.ouvintes) ouvinte({ canais })
      }),
    ligado: async () => {
      ligacao.ligar?.resolver()
      await avancar(0)
    },
    falhou: async () => {
      ligacao.ligar?.rejeitar(new Error("could not reach the homeserver"))
      await avancar(0)
    },
  }
}

function semRede(): () => void {
  const antes = Object.getOwnPropertyDescriptor(navigator, "onLine")
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false })
  return () => {
    if (antes) Object.defineProperty(navigator, "onLine", antes)
    else delete (navigator as { onLine?: boolean }).onLine
  }
}

describe("the opening after entering", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    postLoginHold.capMs = POST_LOGIN_CAP_MS
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    // Back to the package's default for the tests: off (see `testes/lingua-de-teste.ts`).
    postLoginHold.capMs = 0
  })

  it("the number: a 5 s ceiling, and no fixed wait", () => {
    expect(POST_LOGIN_CAP_MS).toBe(5_000)
  })

  it("leaves when the catch-up ends at 300 ms, not later", async () => {
    const { emitir, ligado } = await entrar()
    emitir("connecting")
    expect(aberturaNoEcra()).toBe(true)
    await avancar(150)
    emitir("online")
    await avancar(149)
    expect(aberturaNoEcra()).toBe(true)
    expect(layoutAberto()).toBe(false)
    await avancar(1)
    await ligado()
    expect(layoutAberto()).toBe(true)
    expect(aberturaNoEcra()).toBe(false)
  })

  it("leaves when the open room is caught up, while other channels still catch up", async () => {
    const { emitir, recuperar } = await entrar()
    emitir("connecting")
    emitir("online")
    recuperar([ADEGA, LAGAR])
    await avancar(300)
    expect(aberturaNoEcra()).toBe(true)
    recuperar([ADEGA])
    await avancar(0)
    expect(layoutAberto()).toBe(true)
  })

  it("a channel that is not the open room ending first does not release it", async () => {
    const { emitir, recuperar } = await entrar()
    emitir("online")
    recuperar([ADEGA, LAGAR])
    recuperar([LAGAR])
    await avancar(100)
    expect(aberturaNoEcra()).toBe(true)
    expect(layoutAberto()).toBe(false)
  })

  it("leaves at the 5 s ceiling when the catch-up never ends", async () => {
    const { emitir, recuperar } = await entrar()
    emitir("connecting")
    emitir("online")
    recuperar([LAGAR])
    await avancar(POST_LOGIN_CAP_MS - 1)
    expect(aberturaNoEcra()).toBe(true)
    expect(layoutAberto()).toBe(false)
    await avancar(1)
    expect(layoutAberto()).toBe(true)
  })

  it("does not hold without a network", async () => {
    const repor = semRede()
    try {
      await entrar()
      expect(layoutAberto()).toBe(true)
      expect(aberturaNoEcra()).toBe(false)
    } finally {
      repor()
    }
  })

  it("does not hold once the connection failed", async () => {
    const { emitir, falhou } = await entrar()
    emitir("connecting")
    await falhou()
    expect(layoutAberto()).toBe(true)
  })

  it("once open, a drop and a new catch-up do not bring the opening back", async () => {
    const { emitir, ligado, recuperar } = await entrar()
    emitir("online")
    await ligado()
    expect(layoutAberto()).toBe(true)
    emitir("reconnecting")
    emitir("online")
    recuperar([LAGAR])
    await avancar(POST_LOGIN_CAP_MS)
    expect(layoutAberto()).toBe(true)
    expect(aberturaNoEcra()).toBe(false)
  })
})
