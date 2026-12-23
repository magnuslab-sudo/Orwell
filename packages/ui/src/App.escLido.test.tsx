import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ChannelRoom, EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { APRESENTADOS_KEY } from "./hooks/usePrefs.js"
import { desligarEstadoDaConta } from "./lib/estadoDaConta.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * Esc and Shift+Esc mark as read (P4.4, 1.4.16), in the shell. Esc acts last:
 * a dialog, a menu, a reply or the mention menu take it first, and then
 * nothing is marked. See `useAtalhos`.
 */

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")
const LAGAR = moradaDeTeste("lagar", "casa.pt")
const FILHO = moradaDeTeste("lagar segredo", "casa.pt")

const sala = (room: string, name: string): ChannelRoom => ({ room, name, category: "", kind: "text", position: room === "" ? -1 : 1 })

let onConnection: ((payload: unknown) => void) | null = null
let onMessage: ((message: unknown) => void) | null = null

function ponte(): EnclaveBridge {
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
      list: async () => [LAGAR, FILHO],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: vi.fn(async () => ({ ok: true })),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      history: async () => [],
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      meta: (channel: string) => (channel === LAGAR ? { name: "Lagar" } : null),
      rooms: (channel: string) => (channel === LAGAR ? [sala("", "Geral"), sala("obras", "Obras")] : []),
      privadas: {
        nascePrivada: () => false,
        criarSala: async () => ({ canal: FILHO, privada: true }),
        salas: (channel: string) =>
          channel === LAGAR ? [{ filho: FILHO, room: "segredo", name: "Segredo", category: "", kind: "text" as const, position: 2 }] : [],
        paiDe: (canal: string) => (canal === FILHO ? LAGAR : null),
        acesso: () => null,
        definirAcesso: async () => {},
        porActualizar: () => 0,
        tornarPrivada: async () => FILHO,
        abrir: async () => {},
      },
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
      directory: async () => ({ [ANA]: { displayName: "Ana", donations: [] } }),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    estado: {
      lidas: async () => ({}),
      marcarLido: vi.fn(async () => ({ ok: true })),
      arquivo: async () => ({}),
      arquivar: async () => ({ ok: true }),
      desarquivar: async () => ({ ok: true }),
      preferencias: async () => ({}),
      definirPreferencia: async () => ({ ok: true }),
    },
    on: {
      message: (handler: (message: unknown) => void) => {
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
      lidas: () => () => {},
      arquivo: () => () => {},
      preferencias: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(APRESENTADOS_KEY, JSON.stringify([LAGAR]))
})
afterEach(() => {
  cleanup()
  desligarEstadoDaConta()
})

const caixa = (): HTMLTextAreaElement => document.querySelector<HTMLTextAreaElement>(".chat-composer .composer-line textarea")!
const anuncio = (): string => document.querySelector("[data-anuncio-de-lido]")?.textContent ?? ""
/** Esc acts after every other listener had its turn (a timer), so a "nothing" needs a beat. */
const umInstante = (): Promise<void> => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50))
})

let seq = 0
const mensagem = (channel: string, body: string) => ({
  channel,
  seq: ++seq,
  sender: ANA,
  aoVivo: true,
  payload: { t: "message", id: `m${seq}`, body, sentAt: Date.now() - 1_000 },
})

async function abrirApp(bridge = ponte()): Promise<{ user: ReturnType<typeof userEvent.setup>; bridge: EnclaveBridge }> {
  const user = userEvent.setup()
  render(<App bridge={bridge} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await act(async () => {
    onConnection?.({ state: "online" })
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(caixa()).toBeTruthy())
  return { user, bridge }
}

describe("Esc and Shift+Esc mark as read (1.4.16)", () => {
  it("Escape with the focus in the text box marks the open room as read", async () => {
    const { user, bridge } = await abrirApp()
    const marcar = bridge.estado!.marcarLido as ReturnType<typeof vi.fn>
    await act(async () => {
      onMessage?.(mensagem(LAGAR, "olá"))
    })
    caixa().focus()
    marcar.mockClear()
    await user.keyboard("{Escape}")
    await vi.waitFor(() => expect(anuncio()).toBe(strings.atalhos.lida))
  })

  it("Escape marks only the open room, up to its newest message: the other rooms keep their count (R1-24)", async () => {
    const { user, bridge } = await abrirApp()
    const marcar = bridge.estado!.marcarLido as ReturnType<typeof vi.fn>
    const aberta = mensagem(LAGAR, "na sala aberta")
    const noutra = { ...mensagem(LAGAR, "na sala das obras"), payload: { t: "message", id: "obras-1", body: "na sala das obras", sentAt: Date.now() - 500, room: "obras" } }
    await act(async () => {
      onMessage?.(aberta)
      onMessage?.(noutra)
    })
    const obras = (): HTMLElement =>
      [...document.querySelectorAll<HTMLElement>(".room-tree .room-row, .room-tree button.room")].find((linha) => /Obras/.test(linha.textContent ?? ""))!
    await vi.waitFor(() => expect(obras().querySelector(".badge, .unread-count, [data-por-ler]")?.textContent ?? obras().textContent).toMatch(/1/))
    caixa().focus()
    marcar.mockClear()
    await user.keyboard("{Escape}")
    await vi.waitFor(() => expect(anuncio()).toBe(strings.atalhos.lida))
    await umInstante()
    // Never the mark of the whole channel: that mark reads every room, on every device of the account.
    expect(marcar.mock.calls.filter(([chave]) => chave === LAGAR)).toEqual([])
    // And never the clock: a mark at "now" reads what was sent before and has not arrived yet.
    for (const [, at] of marcar.mock.calls) expect(at).toBeLessThanOrEqual(aberta.payload.sentAt)
    expect(obras().textContent).toMatch(/1/)
  })

  it("the status region says the room was marked", async () => {
    const { user } = await abrirApp()
    const regiao = document.querySelector("[data-anuncio-de-lido]")
    expect(regiao?.getAttribute("role")).toBe("status")
    expect(regiao?.classList.contains("sr-only")).toBe(true)
    caixa().focus()
    await user.keyboard("{Escape}")
    await vi.waitFor(() => expect(regiao?.textContent).toBe(strings.atalhos.lida))
  })

  it("with a dialog open, Escape only closes the dialog", async () => {
    const { user } = await abrirApp()
    await user.keyboard("{Control>}k{/Control}")
    expect(screen.getByRole("dialog", { name: strings.saltar.titulo })).toBeTruthy()
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog", { name: strings.saltar.titulo })).toBeNull()
    await umInstante()
    expect(anuncio()).toBe("")
  })

  it("with a reply in progress, Escape cancels the reply and marks nothing", async () => {
    const { user } = await abrirApp()
    await act(async () => {
      onMessage?.(mensagem(LAGAR, "responde-me"))
    })
    // The reply through the message menu, as `App.respostas.test.tsx` does.
    await user.pointer({ keys: "[MouseRight]", target: await screen.findByText("responde-me") })
    await user.click(await screen.findByRole("menuitem", { name: strings.respostas.responder }))
    await vi.waitFor(() => expect(document.querySelector(".composer-resposta")).not.toBeNull())
    caixa().focus()
    await user.keyboard("{Escape}")
    await vi.waitFor(() => expect(document.querySelector(".composer-resposta")).toBeNull())
    await umInstante()
    expect(anuncio()).toBe("")
  })

  it("with the mention menu open, Escape only closes the menu", async () => {
    const { user } = await abrirApp()
    await user.click(caixa())
    await user.keyboard("@a")
    await vi.waitFor(() => expect(caixa().getAttribute("aria-expanded")).toBe("true"))
    await user.keyboard("{Escape}")
    await vi.waitFor(() => expect(caixa().getAttribute("aria-expanded")).not.toBe("true"))
    await umInstante()
    expect(anuncio()).toBe("")
    expect(caixa().value).toBe("@a")
  })

  it("Shift and Escape marks every room of the community", async () => {
    const { user, bridge } = await abrirApp()
    const marcar = bridge.estado!.marcarLido as ReturnType<typeof vi.fn>
    await act(async () => {
      onMessage?.(mensagem(FILHO, "no segredo"))
    })
    marcar.mockClear()
    caixa().focus()
    await user.keyboard("{Shift>}{Escape}{/Shift}")
    await vi.waitFor(() => expect(anuncio()).toBe(strings.atalhos.comunidadeLida))
    await vi.waitFor(() => expect(marcar.mock.calls.map((c) => c[0])).toContain(FILHO))
  })

  it("in Explore, Escape marks nothing", async () => {
    const bridge = ponte()
    ;(bridge as { explore?: unknown }).explore = {
      available: async () => true,
      index: async () => ({ listings: [], rejected: 0 }),
      join: async () => "",
      canManage: async () => false,
      stateOf: async () => null,
      freeSlots: async () => 4,
      publish: async () => ({ ok: true }),
      withdraw: async () => ({ ok: true }),
      linkCreate: async () => "",
      linkJoin: async () => "",
      linkRevoke: async () => ({ ok: true }),
      links: async () => [],
      report: async () => ({ ok: true }),
    }
    const { user } = await abrirApp(bridge)
    await user.click(await screen.findByRole("button", { name: strings.rail.exploreCommunities }))
    await screen.findByRole("heading", { level: 1, name: strings.explore.title })
    await user.keyboard("{Escape}")
    await umInstante()
    expect(anuncio()).toBe("")
  })
})
