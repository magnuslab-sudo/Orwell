import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { chavesDaLigacao, formatarLigacao } from "@enclave/protocol"
import type { ChannelRoom, ConnectionState, EnclaveBridge, StartupLink } from "./bridge.js"
import { App } from "./App.js"
import { APRESENTADOS_KEY } from "./hooks/usePrefs.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"
import { arrastar, ponteiro } from "./testes/ponteiro.js"

/**
 * The phone layout, option B (20/11/2026), at 390 x 844.
 *
 * Four tabs at the bottom. Communities is the 72 px rail of communities and
 * the channels of the chosen one. Tapping a channel pushes its conversation
 * full screen; the back arrow, the browser back button and a swipe from the
 * left edge take it off. The members button pushes the members. The tabs
 * show only on a list.
 *
 * jsdom has no media queries: `matchMedia` is stubbed to say "390 px, a
 * finger". Without it (the last block) the desktop layout is what renders,
 * and nothing of this exists.
 */

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")
const LAGAR = "!lagar:casa.pt"
const ADEGA = "!adega:casa.pt"

const SALAS: Record<string, ChannelRoom[]> = {
  [LAGAR]: [
    { room: "", name: "geral", category: "", kind: "text", position: 0 },
    { room: "prensa", name: "prensa", category: "", kind: "text", position: 1 },
  ],
  [ADEGA]: [
    { room: "", name: "geral", category: "", kind: "text", position: 0 },
    { room: "barricas", name: "barricas", category: "", kind: "text", position: 1 },
  ],
}

let onConnection: ((payload: unknown) => void) | null = null
const setRoom = vi.fn(async () => ({ ok: true }))

function ponte(): EnclaveBridge {
  onConnection = null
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
      list: async () => [LAGAR, ADEGA],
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
      rooms: (channel: string) => SALAS[channel] ?? [],
      closedRooms: () => [],
      categories: () => [],
      mayEdit: () => true,
      rolesFor: () => [],
      setRoom: setRoom,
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

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Object.defineProperty(window, "innerWidth", { configurable: true, value: larguraOriginal })
  Object.defineProperty(window, "innerHeight", { configurable: true, value: alturaOriginal })
})

async function abrir(
  mudar?: (bridge: EnclaveBridge) => void,
  props: { startupLink?: StartupLink } = {},
): Promise<ReturnType<typeof userEvent.setup>> {
  localStorage.setItem(APRESENTADOS_KEY, JSON.stringify([LAGAR, ADEGA]))
  const user = userEvent.setup()
  const bridge = ponte()
  mudar?.(bridge)
  render(<App bridge={bridge} {...props} />)
  await waitFor(() => expect(document.querySelector(".app")).not.toBeNull())
  await act(async () => {
    onConnection?.({ state: "online" as ConnectionState })
    await Promise.resolve()
  })
  await act(async () => {
    await Promise.resolve()
  })
  return user
}

const app = (): HTMLElement => document.querySelector(".app") as HTMLElement
const separadores = (): HTMLElement | null => document.querySelector(".separadores")
const carril = (): HTMLElement => document.querySelector(".carril-comunidades") as HTMLElement
const sala = (nome: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>(".room-tree button.room")].find((botao) =>
    new RegExp(nome).test(botao.textContent ?? ""),
  ) as HTMLElement
const empurrado = (): HTMLElement | null => document.querySelector(".ecra-empurrado")

async function abrirSala(user: ReturnType<typeof userEvent.setup>, nome: string): Promise<void> {
  await waitFor(() => expect(sala(nome)).toBeTruthy())
  await user.click(sala(nome))
  await waitFor(() => expect(empurrado()).not.toBeNull())
}

describe("telemóvel, opção B: a lista de Comunidades", () => {
  it("opens on the Communities list: the rail, the channels and the five tabs; no conversation and no drawer button", async () => {
    telemovel()
    await abrir()
    expect(app().classList.contains("telemovel")).toBe(true)
    expect(app().dataset.separador).toBe("comunidades")
    expect(app().dataset.profundidade).toBe("0")
    const nomes = within(carril())
      .getAllByRole("button")
      .map((botao) => botao.getAttribute("aria-label"))
    expect(nomes).toEqual(["lagar", "adega", strings.telemovel.novaComunidade])
    expect(within(separadores() as HTMLElement).getAllByRole("button")).toHaveLength(5)
    expect(empurrado()).toBeNull()
    // The two old doors to the channel column are not drawn on the phone.
    expect(document.querySelector(".drawer-scrim")).toBeNull()
    expect(document.querySelector(".sidebar")?.classList.contains("open")).toBe(false)
  })

  it("tapping a community on the rail shows its channels, and opens no conversation", async () => {
    telemovel()
    const user = await abrir()
    await waitFor(() => expect(sala("prensa")).toBeTruthy())
    await user.click(within(carril()).getByRole("button", { name: "adega" }))
    await waitFor(() => expect(sala("barricas")).toBeTruthy())
    expect(sala("prensa")).toBeUndefined()
    expect(empurrado()).toBeNull()
    expect(app().dataset.profundidade).toBe("0")
  })

  it("tapping a channel pushes the conversation: back arrow, the channel with the community under it, search and members; the tabs go", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    expect(app().dataset.profundidade).toBe("1")
    const topo = empurrado()?.querySelector(".topbar") as HTMLElement
    expect(within(topo).getByRole("button", { name: strings.telemovel.voltar })).toBeTruthy()
    expect(within(topo).getByRole("heading", { level: 1 }).textContent).toBe("prensa")
    expect(topo.querySelector(".topbar-comunidade")?.textContent).toBe("lagar")
    expect(within(topo).getByRole("button", { name: strings.chat.searchToggle })).toBeTruthy()
    expect(within(topo).getByRole("button", { name: strings.chat.membersToggle })).toBeTruthy()
    expect(separadores()).toBeNull()
    // The list stays under it, mounted and out of reach.
    expect((document.querySelector(".sidebar") as HTMLElement).inert).toBe(true)
  })

  it("the back arrow takes the conversation off, and the tabs come back", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    await user.click(within(empurrado() as HTMLElement).getAllByRole("button", { name: strings.telemovel.voltar })[0] as HTMLElement)
    await waitFor(() => expect(empurrado()).toBeNull())
    expect(separadores()).not.toBeNull()
    expect((document.querySelector(".sidebar") as HTMLElement).inert).toBe(false)
  })

  it("growing past 840 px with a conversation pushed gives the column back its clicks (no inert left over)", async () => {
    // A phone turned on its side, a tablet, a window made wider: the media query changes live.
    let estreito = true
    const ouvintes = new Set<() => void>()
    vi.stubGlobal(
      "matchMedia",
      vi.fn((consulta: string) => ({
        get matches() {
          return consulta === "(max-width: 840px)" ? estreito : consulta.includes("pointer: coarse") || consulta.includes("hover: none")
        },
        media: consulta,
        addEventListener: (_: string, ouvinte: () => void) => ouvintes.add(ouvinte),
        removeEventListener: (_: string, ouvinte: () => void) => ouvintes.delete(ouvinte),
        addListener: () => {},
        removeListener: () => {},
      })),
    )
    const user = await abrir()
    await abrirSala(user, "prensa")
    expect((document.querySelector(".sidebar") as HTMLElement).inert).toBe(true)
    estreito = false
    act(() => {
      for (const ouvinte of ouvintes) ouvinte()
    })
    await waitFor(() => expect(app().classList.contains("telemovel")).toBe(false))
    expect((document.querySelector(".sidebar") as HTMLElement).inert).toBe(false)
  })

  it("the browser back button (and the system back gesture) takes the conversation off", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    await act(async () => {
      window.history.back()
      await new Promise((resolver) => setTimeout(resolver, 30))
    })
    await waitFor(() => expect(empurrado()).toBeNull())
    expect(separadores()).not.toBeNull()
  })

  it("a swipe from the left edge takes the conversation off", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    const borda = empurrado()?.querySelector(".borda-de-voltar") as HTMLElement
    act(() => arrastar(borda, { x: 4, y: 420 }, { x: 300, y: 430 }))
    await waitFor(() => expect(empurrado()).toBeNull())
  })

  it("a sideways swipe in the middle of the conversation is not a back", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    const conversa = empurrado()?.querySelector(".timeline") as HTMLElement
    act(() => arrastar(conversa, { x: 150, y: 420 }, { x: 380, y: 420 }))
    expect(empurrado()).not.toBeNull()
  })

  it("the members button pushes the members over the conversation; back closes only the members", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    await user.click(screen.getByRole("button", { name: strings.chat.membersToggle }))
    const membros = document.querySelector(".members") as HTMLElement
    expect(membros.classList.contains("open")).toBe(true)
    expect(app().dataset.profundidade).toBe("2")
    await user.click(within(membros).getByRole("button", { name: strings.telemovel.voltar }))
    expect(membros.classList.contains("open")).toBe(false)
    expect(app().dataset.profundidade).toBe("1")
    expect(empurrado()).not.toBeNull()
  })

  /*
    U22 (1.4.7): in a voice room and in the AFK room the members are a pushed
    screen too. Before, the panel was drawn only on a wide screen: the tap
    opened nothing and added a dead back step.
  */
  const comSalasDeVoz = (bridge: EnclaveBridge): void => {
    bridge.channels.rooms = (channel: string) =>
      channel === LAGAR
        ? [
            ...(SALAS[LAGAR] ?? []),
            { room: "conversa", name: "conversa", category: "", kind: "voice", position: 2 },
            { room: "dormir", name: "dormir", category: "", kind: "voice", position: 3, afk: { minutos: 5 } },
          ]
        : (SALAS[channel] ?? [])
    // Out of the call: a tap on a voice room tries to join, and this bridge has no media.
    ;(bridge as unknown as { call: Record<string, unknown> }).call = {
      ...(bridge.call as unknown as Record<string, unknown>),
      join: async () => {
        throw new Error("no call")
      },
      leave: async () => {},
    }
  }
  for (const [tipo, nome] of [["voice", "conversa"], ["AFK", "dormir"]] as const) {
    it(`in ${tipo === "AFK" ? "an" : "a"} ${tipo} room the members button pushes the members; back closes only the members`, async () => {
      telemovel()
      // jsdom has no media: the call preview's video plays nothing.
      vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined)
      const user = await abrir(comSalasDeVoz)
      await abrirSala(user, nome)
      await user.click(screen.getByRole("button", { name: strings.chat.membersToggle }))
      const membros = document.querySelector(".members") as HTMLElement | null
      expect(membros).not.toBeNull()
      expect(membros!.classList.contains("open")).toBe(true)
      expect(app().dataset.profundidade).toBe("2")
      await user.click(within(membros!).getByRole("button", { name: strings.telemovel.voltar }))
      expect(app().dataset.profundidade).toBe("1")
      expect(empurrado()).not.toBeNull()
    })
  }

  it("the browser back button closes the members first, then the conversation", async () => {
    telemovel()
    const user = await abrir()
    await abrirSala(user, "prensa")
    await user.click(screen.getByRole("button", { name: strings.chat.membersToggle }))
    await act(async () => {
      window.history.back()
      await new Promise((resolver) => setTimeout(resolver, 30))
    })
    await waitFor(() => expect(app().dataset.profundidade).toBe("1"))
    expect(document.querySelector(".members")?.classList.contains("open")).toBe(false)
    await act(async () => {
      window.history.back()
      await new Promise((resolver) => setTimeout(resolver, 30))
    })
    await waitFor(() => expect(empurrado()).toBeNull())
  })

  it("tapping the open tab again takes it back to its list", async () => {
    telemovel()
    const user = await abrir()
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.tu }))
    await user.click(within(document.querySelector(".menu-do-tu-lista") as HTMLElement).getByRole("button", { name: strings.telemovel.definicoes }))
    expect(app().dataset.profundidade).toBe("1")
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.tu }))
    expect(app().dataset.profundidade).toBe("0")
  })
})

describe("telemóvel, opção B: menus inteiros por toque longo", () => {
  /** The entries of the menu on screen, in order. */
  const entradas = (): string[] => screen.getAllByRole("menuitem").map((item) => item.textContent ?? "")

  it("a long press on a channel opens the SAME menu as the right click on a computer, in a sheet", async () => {
    // The computer first: the right click on the room line.
    const noComputador = await (async () => {
      await abrir()
      await waitFor(() => expect(sala("prensa")).toBeTruthy())
      fireEvent.contextMenu(sala("prensa").closest(".room-row") ?? sala("prensa"), { clientX: 100, clientY: 200 })
      const lista = entradas()
      cleanup()
      return lista
    })()
    expect(noComputador.length).toBeGreaterThan(2)

    telemovel()
    await abrir()
    await waitFor(() => expect(sala("prensa")).toBeTruthy())
    const linha = sala("prensa")
    ponteiro(linha, "pointerdown", { clientX: 200, clientY: 300 })
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 650))
    })
    const menu = screen.getByRole("menu")
    expect(menu.className).toContain("context-folha")
    // The same entries in the same order, plus "Mover" after "Mudar o nome": the
    // phone's door to the order that the computer changes by dragging.
    const noTelemovel = entradas()
    expect(noTelemovel.filter((entrada) => !entrada.startsWith(strings.menu.mover))).toEqual(noComputador)
    expect(noTelemovel[noTelemovel.indexOf(strings.menu.renameRoom) + 1]).toMatch(new RegExp(`^${strings.menu.mover}`))
  })

  it("a long press on a community face in the rail opens the community menu, the same one as its line", async () => {
    const noComputador = await (async () => {
      await abrir()
      await waitFor(() => expect(document.querySelector(".channel-row")).not.toBeNull())
      fireEvent.contextMenu(document.querySelector(".channel-row") as HTMLElement, { clientX: 100, clientY: 200 })
      const lista = entradas()
      cleanup()
      return lista
    })()

    telemovel()
    await abrir()
    ponteiro(within(carril()).getByRole("button", { name: "lagar" }), "pointerdown", { clientX: 36, clientY: 80 })
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 650))
    })
    expect(screen.getByRole("menu").className).toContain("context-folha")
    expect(entradas()).toEqual(noComputador)
  })
})

describe("telemóvel: a linha da comunidade e as portas de entrada (decisões de 20/11/2026)", () => {
  it("a long press on the community line opens only the menu sheet: no conversation is pushed under it", async () => {
    telemovel()
    await abrir()
    await waitFor(() => expect(document.querySelector(".channel-row")).not.toBeNull())
    ponteiro(document.querySelector(".channel-row") as HTMLElement, "pointerdown", { clientX: 120, clientY: 90 })
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 650))
    })
    expect(screen.getByRole("menu").className).toContain("context-folha")
    expect(empurrado()).toBeNull()
    expect(app().dataset.profundidade).toBe("0")
    // The system's own long press (contextmenu, as Android Chrome sends it) is the same: only the menu.
    fireEvent.contextMenu(document.querySelector(".channel-row") as HTMLElement, { clientX: 120, clientY: 90 })
    expect(empurrado()).toBeNull()
  })

  it("on a computer the right click on the community line still picks the channel first", async () => {
    await abrir()
    await waitFor(() => expect(document.querySelectorAll(".channel-row").length).toBeGreaterThan(1))
    const adega = [...document.querySelectorAll<HTMLElement>(".channel-row")].find((linha) => /adega/.test(linha.textContent ?? ""))!
    fireEvent.contextMenu(adega, { clientX: 100, clientY: 200 })
    await waitFor(() => expect(adega.classList.contains("current")).toBe(true))
  })

  it("on the phone the + of the rail creates, and the list has no place to paste a link (1.4.11: join by opening the link)", async () => {
    telemovel()
    await abrir()
    expect(within(carril()).getByRole("button", { name: strings.telemovel.novaComunidade })).toBeTruthy()
    expect(document.querySelector(".join-link")).toBeNull()
    expect(screen.queryByRole("textbox", { name: /link/i })).toBeNull()
  })

  it("the + of the rail is called Create channel, like the + on a computer", () => {
    expect(strings.telemovel.novaComunidade).toBe(strings.sidebar.createRoom)
    expect(strings.telemovel.novaComunidade).toBe("Criar comunidade")
  })

  /** The cap on channels (1.3.26): the server says how many this account created and may create. */
  const noTecto = (quota: { criados: number; maximo: number; contaNova: boolean }) => (bridge: EnclaveBridge) => {
    bridge.session.criarCanais = async () => quota
  }
  /** The cap on rooms (1.3.26). */
  const atRoomCap = (quota: { created: number; max: number; newAccount?: boolean }) => (bridge: EnclaveBridge) => {
    bridge.session.roomQuota = async () => quota
  }

  it("at the channel cap the + of the rail stays, grey and aria-disabled; a tap shows why; no paste field appears", async () => {
    telemovel()
    const user = await abrir(noTecto({ criados: 5, maximo: 5, contaNova: false }))
    const frase = strings.sidebar.channelLimit({ maximo: 5, contaNova: false })
    const mais = await waitFor(() => {
      const botao = within(carril()).getByRole("button", { name: strings.telemovel.novaComunidade })
      expect(botao.getAttribute("aria-disabled")).toBe("true")
      return botao
    })
    expect(mais.getAttribute("data-tip")).toBe(frase)
    expect(document.getElementById(mais.getAttribute("aria-describedby") ?? "")?.textContent).toBe(frase)
    await user.click(mais)
    expect(document.body.querySelector(".dica-tocada")?.textContent).toBe(frase)
    // Nothing opens: no "Create channel" sheet.
    expect(screen.queryByRole("heading", { name: strings.prompts.createRoomTitle })).toBeNull()
    expect(document.querySelector(".join-link")).toBeNull()
  })

  it("on a computer, at the channel cap, the + of the column stays, grey, with the 3 days sentence as its tip", async () => {
    await abrir(noTecto({ criados: 1, maximo: 1, contaNova: true }))
    const mais = await waitFor(() => {
      const botao = document.querySelector<HTMLElement>(".header-add.no-tecto")
      expect(botao).not.toBeNull()
      return botao as HTMLElement
    })
    expect(mais.getAttribute("aria-label")).toBe(strings.sidebar.createRoom)
    expect(mais.getAttribute("data-tip")).toBe(strings.sidebar.channelLimit({ maximo: 1, contaNova: true }))
    expect(screen.queryByText(strings.sidebar.noRoomsBefore, { exact: false })).toBeNull()
    expect(document.querySelector(".join-link")).toBeNull()
  })

  it("at the room cap, New room stays, grey, with the room sentence; under it, it works", async () => {
    await abrir(atRoomCap({ created: 12, max: 12, newAccount: true }))
    const nova = await waitFor(() => {
      const botao = screen.getByRole("button", { name: strings.sidebar.newRoom })
      expect(botao.getAttribute("aria-disabled")).toBe("true")
      return botao
    })
    expect(nova.getAttribute("data-tip")).toBe(strings.sidebar.roomLimit({ max: 12, newAccount: true }))
    cleanup()
    await abrir(atRoomCap({ created: 29, max: 30 }))
    const livre = await screen.findByRole("button", { name: strings.sidebar.newRoom })
    expect(livre.getAttribute("aria-disabled")).toBeNull()
  })

  it("under the cap, and with a host that does not say, the + stays", async () => {
    await abrir(noTecto({ criados: 4, maximo: 5, contaNova: false }))
    await waitFor(() => expect(screen.getByRole("button", { name: strings.sidebar.createRoom })).toBeTruthy())
    cleanup()
    await abrir()
    expect(screen.getByRole("button", { name: strings.sidebar.createRoom })).toBeTruthy()
  })
})

describe("telemóvel, opção B: ordenar sem arrastar", () => {
  /*
    On a computer a room moves by drag and drop. A finger has no reliable HTML
    drag, so the phone's room menu carries "Mover": up, down, another category.
  */
  it("the room menu on the phone has Move; Move down publishes the new order", async () => {
    telemovel()
    setRoom.mockClear()
    const user = await abrir()
    await waitFor(() => expect(sala("geral")).toBeTruthy())
    ponteiro(sala("geral"), "pointerdown", { clientX: 200, clientY: 300 })
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 650))
    })
    await user.click(screen.getByRole("menuitem", { name: new RegExp(strings.menu.mover) }))
    await user.click(screen.getByRole("menuitem", { name: strings.menu.moverParaBaixo }))
    await waitFor(() => expect(setRoom).toHaveBeenCalled())
  })

  it("the computer's room menu stays as it was, with no Move (it has the drag)", async () => {
    await abrir()
    await waitFor(() => expect(sala("geral")).toBeTruthy())
    fireEvent.contextMenu(sala("geral"), { clientX: 100, clientY: 200 })
    expect(screen.queryByRole("menuitem", { name: new RegExp(strings.menu.mover) })).toBeNull()
  })
})

describe("telemóvel, opção B: os outros separadores", () => {
  it("Tu: Profile, Feed and Settings, and the account card; an entry pushes its screen with a bar back", async () => {
    telemovel()
    const user = await abrir()
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.tu }))
    expect(app().dataset.separador).toBe("tu")
    const menu = document.querySelector(".menu-do-tu") as HTMLElement
    expect(within(menu).getByRole("button", { name: strings.telemovel.perfil })).toBeTruthy()
    expect(within(menu).getByRole("button", { name: strings.telemovel.mural })).toBeTruthy()
    expect(within(menu).getByRole("button", { name: strings.telemovel.definicoes })).toBeTruthy()
    // The account card: the bell, the microphone and the sound live here on the phone.
    expect(menu.querySelector(".me-faixa")).not.toBeNull()

    await user.click(within(menu).getByRole("button", { name: strings.telemovel.definicoes }))
    // Settings draws its own header with the way back: no second bar.
    const barra = document.querySelector(".ecra-empurrado header") as HTMLElement
    expect(barra.textContent).toContain(strings.telemovel.definicoes)
    await user.click(within(barra).getByRole("button", { name: strings.telemovel.voltar }))
    expect(empurrado()).toBeNull()
    expect(document.querySelector(".menu-do-tu")).not.toBeNull()
  })

  it("each tab keeps its own stack: Settings stays open in Tu while Communities is on screen", async () => {
    telemovel()
    const user = await abrir()
    const tab = (nome: string): HTMLElement => within(separadores() as HTMLElement).getByRole("button", { name: nome })
    await user.click(tab(strings.telemovel.tu))
    await user.click(within(document.querySelector(".menu-do-tu-lista") as HTMLElement).getByRole("button", { name: strings.telemovel.definicoes }))
    await user.click(tab(strings.telemovel.comunidades))
    expect(app().dataset.separador).toBe("comunidades")
    expect(empurrado()).toBeNull()
    await user.click(tab(strings.telemovel.tu))
    expect(document.querySelector(".ecra-empurrado header")?.textContent).toContain(strings.telemovel.definicoes)
  })

  it("Messages shows the direct conversations full screen; Friends shows the tabs of Friends and the list", async () => {
    telemovel()
    const user = await abrir()
    const tab = (nome: string): HTMLElement => within(separadores() as HTMLElement).getByRole("button", { name: nome })
    await user.click(tab(strings.telemovel.mensagens))
    expect(app().dataset.separador).toBe("mensagens")
    expect(document.querySelector(".people-aside")).not.toBeNull()
    expect(screen.getByRole("heading", { name: strings.people.directsTitle })).toBeTruthy()

    await user.click(tab(strings.telemovel.amigos))
    expect(app().dataset.separador).toBe("amigos")
    expect(document.querySelector(".people-bar")).not.toBeNull()
  })
})

describe("the Marketplace (12/2026)", () => {
  it("phone: the Marketplace tab is second, after Communities, and opens Featured with the official bots", async () => {
    telemovel()
    const user = await abrir()
    const nomes = within(separadores() as HTMLElement)
      .getAllByRole("button")
      .map((botao) => botao.getAttribute("aria-label"))
    expect(nomes).toEqual([strings.telemovel.comunidades, strings.telemovel.marketplace, strings.telemovel.mensagens, strings.telemovel.amigos, strings.telemovel.tu])
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.marketplace }))
    expect(app().dataset.separador).toBe("marketplace")
    expect(screen.getByRole("heading", { level: 1, name: strings.marketplace.title })).toBeTruthy()
    expect(screen.getByRole("tab", { name: strings.marketplace.sections.featured }).getAttribute("aria-selected")).toBe("true")
    expect(document.querySelectorAll(".marketplace-tile")).toHaveLength(4)
    // This double says nothing about invites: read only. A tile opens the sheet that says who can.
    await user.click(screen.getByRole("button", { name: strings.marketplace.bots.rss.name }))
    expect(within(screen.getByRole("dialog")).getByText(strings.marketplace.readOnly)).toBeTruthy()
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: strings.marketplace.needsApp.close }))
    // The tab bar stays: the Marketplace is a list, not a pushed screen.
    expect(separadores()).not.toBeNull()
    expect(app().dataset.profundidade).toBe("0")
  })

  it("phone: the Marketplace top menu has Themes, with Aurora and Apply (1.4.11)", async () => {
    telemovel()
    const user = await abrir()
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.marketplace }))
    await user.click(screen.getByRole("tab", { name: strings.marketplace.sections.themes }))
    const tile = document.querySelector<HTMLElement>('.marketplace-tile[data-theme-item="aurora"]')
    expect(tile).not.toBeNull()
    await user.click(within(tile as HTMLElement).getByRole("button", { name: `${strings.marketplace.themes.apply} ${strings.marketplace.themes.aurora.name}` }))
    expect(document.documentElement.dataset.theme).toBe("aurora")
    expect(separadores()).not.toBeNull()
  })

  it("computer: the rail button between Me and Communities opens the Marketplace; who may invite opens the setup from a tile, with the rooms of the channel", async () => {
    const user = await abrir((bridge) => {
      bridge.channels.mayInvite = (canal) => canal === LAGAR
      bridge.localBots = portaDosBots().porta
    })
    const rail = document.querySelector(".rail") as HTMLElement
    const nomes = within(rail)
      .getAllByRole("button")
      .map((botao) => botao.getAttribute("aria-label"))
    const eu = nomes.indexOf(strings.rail.profile)
    expect(nomes.slice(eu, eu + 5)).toEqual([strings.rail.profile, strings.rail.marketplace, strings.rail.chat, strings.rail.social, strings.rail.people])
    const botao = within(rail).getByRole("button", { name: strings.rail.marketplace })
    await user.click(botao)
    expect(botao.getAttribute("aria-current")).toBe("page")
    const tiles = [...document.querySelectorAll<HTMLElement>(".marketplace-tile")]
    expect(tiles).toHaveLength(4)
    // The page's own column, beside the tiles.
    expect(screen.getByRole("complementary", { name: strings.marketplace.column.label })).toBeTruthy()
    await user.click(tiles[0]!)
    const dialogo = screen.getByRole("dialog")
    const canal = within(dialogo).getByLabelText(strings.marketplace.form.community) as HTMLSelectElement
    expect([...canal.options].map((o) => o.value)).toEqual([LAGAR])
    // The default room first; the others are offered.
    const sala = within(dialogo).getByLabelText(strings.marketplace.form.roomFor.rss) as HTMLSelectElement
    expect([...sala.options].map((o) => o.textContent)).toEqual([strings.marketplace.form.defaultRoom, "prensa"])
  })
})

describe("the bots on this device, through the bridge", () => {
  it("the app starts them when it opens; install seats the bot with no invite link; the status follows; Remove removes", async () => {
    const bots = portaDosBots()
    const convites: unknown[] = []
    const user = await abrir((bridge) => {
      bridge.channels.mayInvite = () => true
      bridge.localBots = bots.porta
      bridge.invites.create = async (canal, politica) => {
        convites.push([canal, politica])
        return "https://casa.pt/app/convite#bot"
      }
    })
    await waitFor(() => expect(bots.porta.start).toHaveBeenCalled())
    await user.click(within(document.querySelector(".rail") as HTMLElement).getByRole("button", { name: strings.rail.marketplace }))
    await user.click(screen.getByRole("button", { name: strings.marketplace.bots.uptime.name }))
    const dialogo = screen.getByRole("dialog")
    await user.type(within(dialogo).getByLabelText(strings.marketplace.form.site(1)), "https://casa.pt/saude")
    await user.click(within(dialogo).getByRole("button", { name: strings.marketplace.form.make }))
    await waitFor(() => expect(bots.porta.install).toHaveBeenCalled())
    // No link (12/2026): the person's session seats the bot in the host, at once.
    expect(convites).toEqual([])
    expect(bots.porta.install.mock.calls[0]![1]).toBe("")
    expect(bots.porta.install.mock.calls[0]![2]).toEqual({})
    const lista = await screen.findByRole("complementary", { name: strings.marketplace.column.label })
    expect(within(lista).getByRole("status").textContent).toBe(strings.marketplace.installed.status.starting)
    act(() => bots.emitir("running"))
    expect(within(lista).getByRole("status").textContent).toBe(strings.marketplace.installed.status.running)
    // Off through the bridge: the switch and the words follow.
    const interruptor = within(lista).getByRole("switch", { name: strings.marketplace.installed.switchLabel })
    await user.click(interruptor)
    expect(bots.porta.setEnabled).toHaveBeenCalledWith("b1", false)
    await waitFor(() => expect(interruptor.getAttribute("aria-checked")).toBe("false"))
    expect(within(lista).getByRole("status").textContent).toBe(strings.marketplace.installed.status.off)
    // Remove: from the bot's settings, which the column opens.
    bots.porta.details.mockImplementation(async () => ({ entry: { bot: "uptime", name: "Estado", channel: LAGAR, rooms: [], runtime: "local", settings: { checks: [{ name: "casa.pt", url: "https://casa.pt/saude", intervalSeconds: 60, failuresBeforeDown: 3 }] } } }) as never)
    await user.click(within(lista).getByRole("button", { name: strings.marketplace.column.openSettings(strings.marketplace.form.defaultName.uptime) }))
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: strings.marketplace.installed.remove }))
    await waitFor(() => expect(within(lista).queryByRole("status")).toBeNull())
    expect(bots.porta.remove).toHaveBeenCalledWith("b1")
  })
})

describe("Support Orwell on Ko-fi (12/2026)", () => {
  it("computer: the Ko-fi link sits directly above Report a bug, for everyone; it opens the exact address outside the app", async () => {
    const abrir_ = vi.fn(async () => {})
    const user = await abrir((bridge) => {
      bridge.bugs = { suportado: async () => true } as never
      bridge.openSupport = abrir_
    })
    const rail = document.querySelector(".rail") as HTMLElement
    await waitFor(() => expect(within(rail).getByRole("button", { name: strings.comunicarErro.botao })).toBeTruthy())
    const kofi = within(rail).getByRole("link", { name: strings.rail.support })
    expect(kofi.getAttribute("href")).toBe("https://ko-fi.com/orwell_eu")
    expect(kofi.getAttribute("target")).toBe("_blank")
    expect(kofi.getAttribute("rel")).toBe("noopener noreferrer")
    expect(kofi.getAttribute("data-tip")).toBe(strings.rail.support)
    expect(kofi.nextElementSibling?.getAttribute("aria-label")).toBe(strings.comunicarErro.botao)
    await user.click(kofi)
    expect(abrir_).toHaveBeenCalledTimes(1)
  })

  it("computer without the bug button: the Ko-fi link still shows", async () => {
    await abrir()
    expect(within(document.querySelector(".rail") as HTMLElement).getByRole("link", { name: strings.rail.support })).toBeTruthy()
  })

  it("phone: the Ko-fi item is in the list of Tu, not in the tab bar", async () => {
    telemovel()
    const user = await abrir()
    expect(within(separadores() as HTMLElement).queryByRole("link", { name: strings.rail.support })).toBeNull()
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.tu }))
    const lista = document.querySelector(".menu-do-tu-lista") as HTMLElement
    const kofi = within(lista).getByRole("link", { name: strings.rail.support })
    expect(kofi.getAttribute("href")).toBe("https://ko-fi.com/orwell_eu")
    expect(kofi.getAttribute("rel")).toBe("noopener noreferrer")
  })
})

describe("no computador nada muda", () => {
  it("without the phone media query: the rail, the column, no tabs and no community rail", async () => {
    await abrir()
    expect(app().classList.contains("telemovel")).toBe(false)
    expect(app().dataset.separador).toBeUndefined()
    expect(document.querySelector(".rail")).not.toBeNull()
    expect(separadores()).toBeNull()
    expect(document.querySelector(".carril-comunidades")).toBeNull()
    expect(document.querySelector(".menu-do-tu")).toBeNull()
    expect(screen.queryByRole("button", { name: strings.telemovel.voltar })).toBeNull()
  })
})

describe("telemóvel: one way back per level of the settings", () => {
  /** The back buttons on the pushed screen, by name. */
  const voltas = (): string[] =>
    within(empurrado() as HTMLElement)
      .getAllByRole("button")
      .map((botao) => botao.getAttribute("aria-label") ?? "")
      .filter((nome) => nome === strings.telemovel.voltar || nome === strings.settings.voltarAsSeccoes)
  /** The header lines that say Settings. */
  const titulos = (): Element[] =>
    [...(empurrado() as HTMLElement).querySelectorAll("header *")].filter(
      (cada) => cada.children.length === 0 && cada.textContent === strings.settings.title,
    )

  it("the list and each section show one back control and one Settings title", async () => {
    telemovel()
    const user = await abrir()
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.tu }))
    await user.click(within(document.querySelector(".menu-do-tu-lista") as HTMLElement).getByRole("button", { name: strings.telemovel.definicoes }))
    const lista = (): HTMLElement => screen.getByRole("navigation", { name: strings.settings.seccoesDoEcra })
    expect(voltas()).toEqual([strings.telemovel.voltar])
    expect(titulos()).toHaveLength(1)
    const nomes = within(lista()).getAllByRole("button").map((botao) => botao.textContent ?? "")
    expect(nomes.length).toBeGreaterThan(1)
    for (const nome of nomes) {
      await user.click(within(lista()).getByRole("button", { name: nome }))
      expect(voltas(), nome).toEqual([strings.settings.voltarAsSeccoes])
      expect(titulos(), nome).toHaveLength(1)
      await user.click(within(empurrado() as HTMLElement).getByRole("button", { name: strings.settings.voltarAsSeccoes }))
      expect(voltas(), nome).toEqual([strings.telemovel.voltar])
    }
    // The way back from the list leaves Settings.
    await user.click(within(empurrado() as HTMLElement).getByRole("button", { name: strings.telemovel.voltar }))
    expect(app().dataset.profundidade).toBe("0")
  })
})

/** A fake of `bridge.localBots`: one list, and the handlers the app listens with. */
function portaDosBots() {
  type Estado = "starting" | "waiting" | "running" | "stopped" | "off" | "error"
  let lista: { id: string; bot: "uptime"; name: string; channel: string; status: Estado; enabled: boolean }[] = []
  const ouvintes = new Set<(estados: typeof lista) => void>()
  const avisar = (): void => ouvintes.forEach((ouvinte) => ouvinte(lista.map((b) => ({ ...b }))))
  const porta = {
    list: vi.fn(async () => lista),
    start: vi.fn(async () => ({ ok: true })),
    install: vi.fn(async (entrada: unknown, _convite: string, _perfil?: unknown) => {
      const e = entrada as { name: string; channel: string }
      lista = [...lista, { id: `b${lista.length + 1}`, bot: "uptime", name: e.name, channel: e.channel, status: "starting", enabled: true }]
      avisar()
      return { ok: true, id: lista.at(-1)!.id }
    }),
    details: vi.fn(async () => null),
    update: vi.fn(async () => ({ ok: true })),
    setEnabled: vi.fn(async (id: string, on: boolean) => {
      lista = lista.map((b) => (b.id === id ? { ...b, enabled: on, status: on ? "starting" : "off" } : b))
      avisar()
      return { ok: true }
    }),
    remove: vi.fn(async (id: string) => {
      lista = lista.filter((b) => b.id !== id)
      avisar()
      return { ok: true }
    }),
    on: (ouvinte: (estados: typeof lista) => void) => {
      ouvintes.add(ouvinte)
      return () => void ouvintes.delete(ouvinte)
    },
  }
  return {
    porta,
    emitir: (estado: Estado) => {
      lista = lista.map((b) => ({ ...b, status: estado }))
      avisar()
    },
  }
}

describe("Explore (1.4.9, decision OC2 of the Explore plan)", () => {
  const comExplorar = (bridge: EnclaveBridge): void => {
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
  }

  it("T47 phone: still five tabs, the second is Explore; its switch shows Explore then Marketplace, and the Marketplace is one tap away", async () => {
    telemovel()
    const user = await abrir(comExplorar)
    await waitFor(() => expect(within(separadores() as HTMLElement).queryByRole("button", { name: strings.telemovel.explorar })).not.toBeNull())
    const nomes = within(separadores() as HTMLElement)
      .getAllByRole("button")
      .map((botao) => botao.getAttribute("aria-label"))
    expect(nomes).toEqual([strings.telemovel.comunidades, strings.telemovel.explorar, strings.telemovel.mensagens, strings.telemovel.amigos, strings.telemovel.tu])
    await user.click(within(separadores() as HTMLElement).getByRole("button", { name: strings.telemovel.explorar }))
    expect(app().dataset.separador).toBe("explorar")
    const troca = screen.getByRole("tablist", { name: strings.explore.switchLabel })
    // Inside the screen's own <main>: beside it, the full-screen main covered it on a phone (e2e-explore.mjs, 1.4.11).
    expect(troca.closest("main.marketplace-main")).not.toBeNull()
    expect(within(troca).getAllByRole("tab").map((t) => t.textContent)).toEqual([strings.rail.explore, strings.rail.marketplace])
    expect(within(troca).getByRole("tab", { name: strings.rail.explore }).getAttribute("aria-selected")).toBe("true")
    expect(screen.getByRole("heading", { level: 1, name: strings.explore.title })).toBeTruthy()
    await user.click(within(troca).getByRole("tab", { name: strings.rail.marketplace }))
    expect(screen.getByRole("heading", { level: 1, name: strings.marketplace.title })).toBeTruthy()
    expect(screen.getByRole("tablist", { name: strings.explore.switchLabel }).closest("main.marketplace-main")).not.toBeNull()
    // The four official bots, as tiles since 1.4.9.
    expect(document.querySelectorAll(".marketplace-tile")).toHaveLength(4)
    expect(app().dataset.separador).toBe("explorar")
  })

  it("T46 computer: Explore is the rail button immediately before Marketplace; no Explore without the bridge", async () => {
    await abrir(comExplorar)
    const rotulos = (): (string | null)[] => [...document.querySelectorAll(".rail .rail-btn")].map((b) => b.getAttribute("aria-label"))
    await waitFor(() => expect(rotulos()).toContain(strings.rail.explore))
    const i = rotulos().indexOf(strings.rail.explore)
    expect(rotulos()[i + 1]).toBe(strings.rail.marketplace)
    expect(rotulos().indexOf(strings.rail.profile)).toBeLessThan(i)
    cleanup()
    await abrir()
    expect(rotulos()).not.toContain(strings.rail.explore)
    expect(rotulos()).toContain(strings.rail.marketplace)
  })

  /*
    Since 1.4.11 the web host reads and clears the address BEFORE the first frame
    (`apps/web/src/convite-arranque.ts`, `lerLigacaoDeArranque`, tested there with the
    address bar) and gives the link to the App as `startupLink`. Here: the App joins
    with it once online, opens the community, and tells the host to forget it.
  */
  it("L-T26: opening an invite link joins once online, opens the community, and the host forgets the link", async () => {
    const segredo = new Uint8Array(32).fill(3)
    const url = formatarLigacao("https://casa.pt/app", LAGAR, chavesDaLigacao(segredo).linkId, segredo)
    const linkJoin = vi.fn(async (_url: string) => LAGAR)
    const forget = vi.fn()
    await abrir(
      (bridge) => {
        comExplorar(bridge)
        ;(bridge as unknown as { explore: { linkJoin: unknown } }).explore.linkJoin = linkJoin
      },
      { startupLink: { link: url, invalid: false, forget } },
    )
    await waitFor(() => expect(linkJoin).toHaveBeenCalledTimes(1))
    expect(linkJoin.mock.calls[0]![0]).toBe(url)
    expect(forget).toHaveBeenCalled()
  })
})

/*
  On a phone a community is joined only by opening its invite link or from Explore (1.4.11):
  the "Join the official Orwell community" entry is not drawn there, in the Communities list
  or anywhere else. Nor on a computer (09/12/2026): joining the official community is
  chosen at sign-up.
*/
const ENTRADA_OFICIAL = /official Orwell (community|channel)|(comunidade|canal) oficial do Orwell/i
describe("telemóvel: entrar numa comunidade só por ligação ou pelo Explorar (1.4.11)", () => {
  const COMUM = "!orwell:casa.pt"
  const comSalaComumPorEntrar = (bridge: EnclaveBridge): void => {
    const sessao = bridge.session as unknown as Record<string, unknown>
    sessao["commonRoom"] = async () => COMUM
    sessao["escolherSalaComum"] = vi.fn(async () => ({ ok: true }))
  }

  it("the phone shows no entry to join the official community, on any tab", async () => {
    telemovel()
    const user = await abrir(comSalaComumPorEntrar)
    await act(async () => {
      await Promise.resolve()
    })
    await waitFor(() => expect(separadores()).not.toBeNull())
    for (const nome of [strings.telemovel.comunidades, strings.telemovel.mensagens, strings.telemovel.amigos, strings.telemovel.tu]) {
      await user.click(within(separadores() as HTMLElement).getByRole("button", { name: nome }))
      expect(screen.queryByRole("button", { name: ENTRADA_OFICIAL })).toBeNull()
      expect(screen.queryByText(ENTRADA_OFICIAL)).toBeNull()
    }
  })

  it("a computer shows no entry either: the choice is made at sign-up", async () => {
    await abrir(comSalaComumPorEntrar)
    await act(async () => {
      await Promise.resolve()
    })
    await screen.findByRole("button", { name: strings.rail.chat })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole("button", { name: ENTRADA_OFICIAL })).toBeNull()
    expect(screen.queryByText(ENTRADA_OFICIAL)).toBeNull()
  })
})

