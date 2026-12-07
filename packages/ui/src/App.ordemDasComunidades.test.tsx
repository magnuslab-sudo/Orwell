import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { desligarEstadoDaConta } from "./lib/estadoDaConta.js"
import { PREFERENCIA_ORDEM_DAS_COMUNIDADES } from "./lib/ordemDasComunidades.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * The person's order of the communities (1.4.6), in the shell: read from the
 * account preferences (the same on every device), and written there by
 * "Move up" / "Move down" in the community menu (the phone's way, and the
 * keyboard's with the menu key).
 */

const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")
const EU = "@eu:casa.pt"
const LAGAR = "!lagar:casa.pt"
const HORTA = "!horta:casa.pt"
const ADEGA = "!adega:casa.pt"

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  desligarEstadoDaConta()
})

function ponte(opcoes: {
  statusRef?: { current: ((status: unknown) => void) | null }
  estado?: NonNullable<EnclaveBridge["estado"]>
  lock?: () => Promise<{ ok: boolean }>
  connect?: () => Promise<{ ok: boolean }>
  unlock?: (secret: string | null) => Promise<{ ok: boolean }>
  destroy?: () => Promise<{ ok: boolean }>
  canais?: string[]
  denuncias?: NonNullable<EnclaveBridge["denuncias"]>
}): EnclaveBridge {
  return {
    vault: {
      status: async () => ({ exists: true, supportsOsProtection: true }),
      unlock: vi.fn(opcoes.unlock ?? (async () => ({ ok: true }))),
      create: async () => ({ ok: true }),
      lock: opcoes.lock ?? (async () => ({ ok: true })),
      destroy: opcoes.destroy ?? (async () => ({ ok: true })),
    },
    identity: {
      load: async () => ({ address: EU, accountId: "eu" }),
      create: async () => ({ address: EU, accountId: "eu" }),
    },
    session: {
      connect: opcoes.connect ?? (async () => ({ ok: true })),
      capabilities: async () => ["mls"],
      setVisible: async () => ({ ok: true }),
    },
    channels: {
      list: async () => opcoes.canais ?? [LAGAR],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU],
      history: async () => [],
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
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      deafChannels: async () => [],
      feedChannel: async () => MURAL_EU,
    },
    profile: {
      get: async () => ({ displayName: "Vera", donations: [] }),
      set: async () => ({ ok: true }),
      directory: async () => ({}),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    ...(opcoes.estado ? { estado: opcoes.estado } : {}),
    ...(opcoes.denuncias ? { denuncias: opcoes.denuncias } : {}),
    on: {
      message: () => () => {},
      epoch: () => () => {},
      status: (handler: (status: unknown) => void) => {
        if (opcoes.statusRef) opcoes.statusRef.current = handler
        return () => {}
      },
      connection: () => () => {},
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
      lidas: () => () => {},
      arquivo: () => () => {},
      preferencias: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}

function estadoFalso(preferencias: Record<string, string> = {}): NonNullable<EnclaveBridge["estado"]> & { lidasGuardadas: Record<string, number> } {
  const lidasGuardadas: Record<string, number> = {}
  return {
    lidasGuardadas,
    lidas: async () => ({ ...lidasGuardadas }),
    marcarLido: vi.fn(async (channel: string, at: number) => {
      if ((lidasGuardadas[channel] ?? -1) < at) lidasGuardadas[channel] = at
      return { ok: true }
    }),
    arquivo: async () => ({}),
    arquivar: vi.fn(async () => ({ ok: true })),
    desarquivar: vi.fn(async () => ({ ok: true })),
    preferencias: async () => ({ ...preferencias }),
    definirPreferencia: vi.fn(async () => ({ ok: true })),
  }
}

const nomesNaBarra = (): string[] =>
  [...document.querySelectorAll(".sidebar .channel-row .channel-name")].map((nome) => nome.textContent ?? "")

describe("the order of the communities (1.4.6)", () => {
  it("the order stored in the account is the order of the bar", async () => {
    const estado = estadoFalso({ [PREFERENCIA_ORDEM_DAS_COMUNIDADES]: `${ADEGA} ${LAGAR}` })
    render(<App bridge={ponte({ estado, canais: [LAGAR, HORTA, ADEGA] })} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    await waitFor(() => expect(nomesNaBarra().length).toBe(3))
    await waitFor(() => expect(nomesNaBarra()[0]).toMatch(/adega/i))
    expect(nomesNaBarra()[1]).toMatch(/lagar/i)
    expect(nomesNaBarra()[2]).toMatch(/horta/i)
  })

  it('"Move down" in the menu of the first community stores the new order in the account; no "Move up" there', async () => {
    const estado = estadoFalso()
    render(<App bridge={ponte({ estado, canais: [LAGAR, HORTA, ADEGA] })} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    await waitFor(() => expect(nomesNaBarra().length).toBe(3))
    const primeira = document.querySelectorAll<HTMLElement>(".sidebar .channel-row")[0]!
    expect(primeira.textContent).toMatch(/lagar/i)
    fireEvent.contextMenu(primeira, { clientX: 10, clientY: 10 })
    expect(screen.queryByRole("menuitem", { name: strings.menu.moverParaCima })).toBeNull()
    fireEvent.click(await screen.findByRole("menuitem", { name: strings.menu.moverParaBaixo }))
    await waitFor(() =>
      expect(estado.definirPreferencia).toHaveBeenCalledWith(PREFERENCIA_ORDEM_DAS_COMUNIDADES, `${HORTA} ${LAGAR} ${ADEGA}`),
    )
    // At once on screen, before the account answers.
    await waitFor(() => expect(nomesNaBarra()[0]).toMatch(/horta/i))
  })
})
