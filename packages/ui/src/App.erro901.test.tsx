import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Profiler } from "react"
import type { FichaDoCanal, StoredChatMessage } from "@enclave/client-core"
import type { EnclaveBridge } from "./bridge.js"
import { strings } from "./strings.js"
import { App } from "./App.js"

/**
 * Error 901 (React error 185) and the endless render loop of a catch-up burst
 * (audit A-001, A-002, A-028).
 *
 * Batches of other people's messages entered `messages` as a transition. The
 * channel seeds, our own messages and the send echoes entered the same state
 * on the default lane. When a default update was queued behind a transition
 * update that was still pending, React re-applied it at each render, and each
 * time it returned a new array. Every effect on `messages` then ran at every
 * render. On the desktop the read marks of the open conversation wrote two
 * stores on each pass, and React stopped at 50 nested updates: Error 901. On
 * the phone list there is no open conversation, so nothing stopped it: one
 * core at 100 % and the transition (the new messages) never drew.
 *
 * These tests render the real App with `lotePorQuadro` (as the web and the
 * desktop do) and drive a catch-up burst with React's real scheduling, not
 * `act`: inside `act` the loop would never return.
 */

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const QUANDO = 1_700_000_000_000
const CANAIS = Array.from({ length: 6 }, (_, i) => `!sala-${i}:casa.pt`)
const [ABERTO, ...TARDIOS] = CANAIS as [string, ...string[]]

const historico = (canal: string): StoredChatMessage[] =>
  Array.from({ length: 50 }, (_, i) => ({
    seq: i + 1,
    sender: ANA,
    at: QUANDO + i * 1000,
    payload: { t: "message", id: `${canal}-m-${i}`, sentAt: QUANDO + i * 1000, body: `linha ${i} em ${canal}` },
  })) as unknown as StoredChatMessage[]

interface Controlo {
  emitir: ((mensagem: unknown) => void) | null
  ligar: ((estado: unknown) => void) | null
  /** The history reads of the late channels, held until the test lets them go. */
  soltar: Map<string, () => void>
}

function ponte(controlo: Controlo): EnclaveBridge {
  const fichas: Record<string, FichaDoCanal> = Object.fromEntries(CANAIS.map((c) => [c, { tipo: "sala" }]))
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
      capabilities: async () => ["mls", "presence"],
      setVisible: async () => ({ ok: true }),
    },
    channels: {
      fichas: () => fichas,
      list: async () => CANAIS,
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: async () => ({ ok: true }),
      declineChannelInvite: async () => ({ ok: true }),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      history: (canal: string) =>
        canal === ABERTO
          ? Promise.resolve(historico(canal))
          : new Promise<StoredChatMessage[]>((resolve) => controlo.soltar.set(canal, () => resolve(historico(canal)))),
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      rooms: () => [{ room: "", name: "geral", category: "", kind: "text", position: 0 }],
      meta: () => null,
      editMessage: async () => ({ ok: true }),
      deleteMessage: async () => ({ ok: true }),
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
      feedChannel: async () => null,
    },
    profile: {
      get: async () => ({ displayName: "Eu", donations: [] }),
      set: async () => ({ ok: true }),
      directory: async () => ({}),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    on: {
      message: (handler: (mensagem: unknown) => void) => {
        controlo.emitir = handler
        return () => {}
      },
      epoch: () => () => {},
      status: () => () => {},
      connection: (handler: (estado: unknown) => void) => {
        controlo.ligar = handler
        return () => {}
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

/** 390 x 844, a finger. */
function telemovel(): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((consulta: string) => ({
      matches: consulta === "(max-width: 840px)" || consulta.includes("pointer: coarse") || consulta.includes("hover: none"),
      media: consulta,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })),
  )
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 })
}

const larguraOriginal = window.innerWidth
const alturaOriginal = window.innerHeight
const rafOriginal = globalThis.requestAnimationFrame
const quadros: FrameRequestCallback[] = []
const contexto = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  localStorage.clear()
  quadros.length = 0
  globalThis.requestAnimationFrame = (f: FrameRequestCallback) => (quadros.push(f), quadros.length)
})

afterEach(() => {
  contexto.IS_REACT_ACT_ENVIRONMENT = true
  cleanup()
  vi.unstubAllGlobals()
  globalThis.requestAnimationFrame = rafOriginal
  Object.defineProperty(window, "innerWidth", { configurable: true, value: larguraOriginal })
  Object.defineProperty(window, "innerHeight", { configurable: true, value: alturaOriginal })
})

const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Opens the account with `lotePorQuadro`, connected; the open channel is seeded, the others wait. */
async function abrir(opcoes: { telemovel: boolean }): Promise<{ controlo: Controlo; commits: { n: number } }> {
  const controlo: Controlo = { emitir: null, ligar: null, soltar: new Map() }
  const commits = { n: 0 }
  render(
    <Profiler id="app" onRender={() => void commits.n++}>
      <App bridge={ponte(controlo)} lotePorQuadro />
    </Profiler>,
  )
  if (opcoes.telemovel) {
    await waitFor(() => expect(document.querySelector(".app")).not.toBeNull())
  } else {
    const user = userEvent.setup()
    await screen.findByRole("button", { name: strings.rail.chat })
    await user.click(screen.getByRole("button", { name: strings.rail.chat }))
  }
  await act(async () => {
    controlo.ligar?.({ state: "online" })
    await Promise.resolve()
  })
  // The open channel is in; the late ones are waiting for their vault read.
  await waitFor(() => expect(controlo.soltar.size).toBeGreaterThan(0), { timeout: 10_000 })
  if (!opcoes.telemovel) await screen.findByText(`linha 49 em ${ABERTO}`, undefined, { timeout: 10_000 })
  return { controlo, commits }
}

const cartaoDeErro = (): boolean => /\b901\b/.test(document.body.textContent ?? "")

/**
 * One message from another person and one late channel seed in the same frame:
 * the batch enters as a transition, then the seed lands on the default lane
 * before the transition renders. Then more of the same, as a catch-up does.
 */
async function rajada(controlo: Controlo, mensagens: number): Promise<void> {
  // Real scheduling from here on: inside `act` the loop never returns.
  contexto.IS_REACT_ACT_ENVIRONMENT = false
  const tardios = [...TARDIOS]
  for (let i = 0; i < mensagens; i++) {
    controlo.emitir?.({
      channel: ABERTO,
      sender: ANA,
      seq: 10_000 + i,
      payload: { t: "message", id: `nova-${i}`, sentAt: QUANDO + 900_000 + i, body: `nova ${i}` },
    })
    for (const f of quadros.splice(0)) f(performance.now())
    const canal = tardios.shift()
    if (canal !== undefined) {
      // The seed of a late channel reads the vault, then sets its lines.
      await waitFor(() => expect(controlo.soltar.has(canal)).toBe(true), { timeout: 5_000 })
      controlo.soltar.get(canal)!()
    }
    await esperar(5)
  }
}

describe("Error 901: a catch-up burst renders through, with no update loop", { timeout: 60_000 }, () => {
  it("desktop: a message from another person and a channel seed in the same frame do not show Error 901", async () => {
    const { controlo, commits } = await abrir({ telemovel: false })
    const antes = commits.n
    await rajada(controlo, 1)
    await esperar(1_000)
    const depois = commits.n - antes
    expect(cartaoDeErro()).toBe(false)
    // A few commits for the batch, the seed and what their effects set; the loop was 51 and a throw.
    expect(depois).toBeLessThan(15)
    expect(screen.getByText("nova 0")).toBeTruthy()
  })

  it("desktop: a burst of messages from another person while the channels seed does not show Error 901", async () => {
    const { controlo, commits } = await abrir({ telemovel: false })
    const antes = commits.n
    await rajada(controlo, 20)
    await esperar(500)
    const quieto = commits.n
    await esperar(1_000)
    expect(cartaoDeErro()).toBe(false)
    expect(screen.getByText("nova 19")).toBeTruthy()
    // Silence after the burst: no commits at all.
    expect(commits.n - quieto).toBe(0)
    expect(commits.n - antes).toBeLessThan(200)
  })

  it("phone, channel list open: a burst of messages while the channels seed, then silence, makes no endless render loop", async () => {
    telemovel()
    const { controlo, commits } = await abrir({ telemovel: true })
    expect(document.querySelector(".ecra-empurrado")).toBeNull()
    await rajada(controlo, 20)
    await esperar(500)
    const quieto = commits.n
    await esperar(1_500)
    expect(cartaoDeErro()).toBe(false)
    // The loop was hundreds of commits a second, for ever.
    expect(commits.n - quieto).toBeLessThanOrEqual(3)
  })
})
