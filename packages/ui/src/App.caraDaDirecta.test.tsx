import { moradaDeTeste } from "../testes/moradas.js"
import type { FichaDoCanal } from "@enclave/client-core"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"

/**
 * The header of a direct shows the friend's face (12/2026).
 *
 * Report from production: in Friends > a direct with a friend, every message
 * showed the friend's portrait, and the header showed a coloured circle with
 * the initial of the name. The header asked `space.meta` for the channel's
 * icon, which a direct never has; the messages ask the directory, which holds
 * the profile the friend published. The header must read the same source, and
 * move when the friend changes the portrait.
 */

afterEach(cleanup)

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const LAGAR = "!lagar:casa.pt"
const MEU_FEED = moradaDeTeste("mural eu", "casa.pt")
const CONVERSA = moradaDeTeste("directa ana eu", "casa.pt")
const FICHAS = (): Record<string, FichaDoCanal> => ({
  [CONVERSA]: { tipo: "directa", par: ANA },
  [MEU_FEED]: { tipo: "mural", dono: EU },
})

const CARA_1 = "data:image/png;base64,Q0FSQS0x"
const CARA_2 = "data:image/png;base64,Q0FSQS0y"

/** What the vault holds of Ana's profile. A live profile makes the interface read it again (A-087). */
let retratoGuardado = CARA_1
let versaoGuardada = 1

function ponte(emitir: { current: ((message: unknown) => void) | null }): EnclaveBridge {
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
      fichas: FICHAS,
      list: async () => [LAGAR, CONVERSA],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      history: async (channel: string) =>
        channel === CONVERSA
          ? [
              {
                seq: 1,
                sender: ANA,
                at: 1_700_000_000_001,
                payload: { t: "message", id: "m1", sentAt: 1_700_000_000_001, body: "olá da Ana", attachments: [], mentions: [] },
              },
            ]
          : [],
      forget: async () => ({ ok: true }),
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
      acceptFollower: vi.fn().mockResolvedValue({ ok: true }),
      acceptFriend: vi.fn().mockResolvedValue({ ok: true }),
      declineFriend: vi.fn().mockResolvedValue({ ok: true }),
      unfriend: vi.fn().mockResolvedValue({ ok: true }),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      deafChannels: async () => [],
      feedChannel: async () => MEU_FEED,
      openDirect: vi.fn(async () => CONVERSA),
    },
    profile: {
      get: async () => ({ displayName: "Vera", donations: [] }),
      set: async () => ({ ok: true }),
      // The vault's copy of Ana's profile: name and portrait.
      directory: async () => ({
        [ANA]: { payload: { t: "profile", displayName: "Ana", updatedAt: versaoGuardada, avatar: { inline: retratoGuardado } } },
      }),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    on: {
      message: (handler: (message: unknown) => void) => {
        emitir.current = handler
        return () => {}
      },
      epoch: () => () => {},
      status: () => () => {},
      connection: () => () => {},
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}

async function abrirADirecta(): Promise<{ emitir: { current: ((message: unknown) => void) | null } }> {
  const emitir: { current: ((message: unknown) => void) | null } = { current: null }
  retratoGuardado = CARA_1
  versaoGuardada = 1
  render(<App bridge={ponte(emitir)} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: strings.rail.people }))
  const coluna = await screen.findByRole("complementary", { name: strings.people.asideLabel })
  const linha = await vi.waitFor(() => {
    const encontrada = coluna.querySelector<HTMLElement>(".direct-row")
    if (!encontrada) throw new Error("a directa ainda não está na coluna")
    return encontrada
  })
  await user.click(within(linha).getAllByRole("button")[0] as HTMLElement)
  await vi.waitFor(() => expect(document.querySelector(".message-avatar")).not.toBeNull())
  return { emitir }
}

function caraNoTopo(): string | null {
  return document.querySelector(".topbar .room-icon img")?.getAttribute("src") ?? null
}

describe("o cabeçalho de uma directa mostra a cara do amigo", () => {
  it("o mesmo retrato que as mensagens", async () => {
    await abrirADirecta()
    // The messages draw Ana's portrait.
    await vi.waitFor(() => expect(document.querySelector(`.message-avatar img[src="${CARA_1}"]`)).not.toBeNull())
    // And the header draws the same one, not her initial.
    await vi.waitFor(() => expect(caraNoTopo()).toBe(CARA_1))
  })

  it("muda quando o amigo muda o retrato", { timeout: 15_000 }, async () => {
    const { emitir } = await abrirADirecta()
    await vi.waitFor(() => expect(caraNoTopo()).toBe(CARA_1))
    // Ana publishes a new portrait: the vault keeps it, and the live profile arrives.
    retratoGuardado = CARA_2
    versaoGuardada = 2
    await act(async () => {
      emitir.current?.({
        channel: CONVERSA,
        sender: ANA,
        seq: 2,
        at: 1_700_000_000_002,
        payload: { t: "profile", displayName: "Ana", updatedAt: 2, avatar: { inline: CARA_2 } },
      })
    })
    await vi.waitFor(() => expect(document.querySelector(`.message-avatar img[src="${CARA_2}"]`)).not.toBeNull(), { timeout: 5000 })
    expect(caraNoTopo()).toBe(CARA_2)
  })
})
