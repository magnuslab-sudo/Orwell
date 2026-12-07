import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ConnectionState, EnclaveBridge } from "./bridge.js"
import type { ChatMessage } from "./types.js"
import { App } from "./App.js"
import { APRESENTADOS_KEY } from "./hooks/usePrefs.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")

afterEach(cleanup)

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
/** The public channel that THIS server announces. See `lib/oficial.ts`. */
const COMUM = "!orwell:casa.pt"
/** A normal channel, which is the other side of the same measurement. */
const LAGAR = "!lagar:casa.pt"

/**
 * The public room is open, and the interface had only one place that said so.
 *
 * The fact: the public room is open to any account on this server by design.
 * It is written in `gateway.ts`, inside `channel.groupinfo.take`, "the code
 * is the room's own policy, which is open to any account on this server by
 * design", and anyone who arrives enters on their own, without invite and
 * without anyone admitting them.
 *
 * The bug: the only place the app said this was the welcome card, which you
 * dismiss with one click and never see again (`useApresentacao` remembers who
 * read it on this device). After that, the public channel is indistinguishable
 * from a private one: the same lock saying "only members can read" above the
 * text box, the same list of names beside it, the same footer of invites
 * teaching that the only way to join is to be invited. Anyone writing there
 * does not know they are in a public place.
 *
 * These tests pin the entire CONNECTION: the server announces the public
 * channel, the shell reads it from `hello.ok`, and the screen tells the truth
 * in the two places a person looks. The sentences themselves are pinned in
 * `MemberPanel.test.tsx`; what we measure here is that they reach the screen
 * for real, and only in the right channel.
 *
 * The welcome card is DISMISSED in `beforeEach` on purpose: this is how the app
 * looks for everyone except in the first minute, and this was the state no one
 * had measured.
 */

let onConnection: ((payload: unknown) => void) | null = null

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
      // The single source of truth: what the server announced in `hello.ok`.
      commonRoom: async () => COMUM,
    },
    channels: {
      list: async () => [COMUM, LAGAR],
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

/** Connect. This is `online` that makes the shell ask what the public channel is. */
async function ligar(state: ConnectionState = "online"): Promise<void> {
  await act(async () => {
    onConnection?.({ state })
    await Promise.resolve()
  })
}

/**
 * Open the app already connected, and go to a channel.
 *
 * Two `act` cycles after `online`: reading the public channel is a promise, and
 * the state it sets only reaches the screen in the next render.
 */
async function abrirCanal(nome: RegExp): Promise<void> {
  const user = userEvent.setup()
  render(<App bridge={ponte()} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await ligar()
  await act(async () => {
    await Promise.resolve()
  })

  const linha = [...document.querySelectorAll(".channel-row")].find((row) => nome.test(row.textContent ?? ""))
  await user.click(linha?.querySelector("button") as HTMLElement)
}

beforeEach(() => {
  // Without this, the public channel welcome card appears and the measurement
  // only counts for the first minute of an account's life. The bug is exactly
  // what happens AFTER it closes.
  localStorage.setItem(APRESENTADOS_KEY, JSON.stringify([COMUM]))
})

describe("o canal comum diz que é aberto, e diz-lo sempre", () => {
  /*
    The lock and the "Open" in the header are gone (since 0.8.0).
    The public channel still says it is open in the member list.
  */
  it('o cabeçalho já não tem o cadeado nem o "Aberto"', async () => {
    await abrirCanal(/orwell/)
    expect(document.querySelector(".topbar .sealed")).toBeNull()
    expect(screen.queryByText("Aberto")).toBeNull()
  })

  it("a lista de pessoas diz que a porta está aberta, que é a pergunta que ela responde", async () => {
    await abrirCanal(/orwell/)
    expect(await screen.findByText(strings.members.openChannel)).toBeTruthy()
  })

  it("num canal normal o cabeçalho também não tem cadeado", async () => {
    await abrirCanal(/lagar/)
    expect(document.querySelector(".topbar .sealed")).toBeNull()
  })

  it("e a lista de um canal normal não anuncia porta aberta nenhuma", async () => {
    await abrirCanal(/lagar/)
    expect(screen.queryByText(strings.members.openChannel)).toBeNull()
  })

  it("continua a dizê-lo depois de o cartão de boas-vindas ter sido lido e fechado", async () => {
    // Proof this is not the card again with different clothes: `beforeEach` marks
    // the channel as already presented, and the card does not appear.
    await abrirCanal(/orwell/)
    expect(screen.queryByText(strings.oficial.apresentacaoBody)).toBeNull()
    expect(await screen.findByText(strings.members.openChannel)).toBeTruthy()
  })
})

describe("e não o diz antes de o saber", () => {
  it("enquanto a ligação não abrir, o canal comum é um canal como os outros", async () => {
    const user = userEvent.setup()
    render(<App bridge={ponte()} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    // Without `online`, no one asked what the public channel is: `commonRoom` is
    // `null`, and `ehCanalOficial` says no to everything. Showing the badge too
    // late is a delay; showing it too early would be a lie.
    const linha = [...document.querySelectorAll(".channel-row")].find((row) =>
      /orwell/.test(row.textContent ?? ""),
    )
    await user.click(linha?.querySelector("button") as HTMLElement)
    expect(screen.queryByText(strings.members.openChannel)).toBeNull()
  })
})

describe('"Entrar no canal oficial do Orwell", para quem está de fora (12/11/2026: no diálogo de entrar)', () => {
  /** The top bridge, with the channel list and the choice that fits. */
  function ponteCom(canais: string[], escolher?: (entrar: boolean) => Promise<{ ok: boolean }>): EnclaveBridge {
    const base = ponte()
    base.channels.list = async () => canais
    // The person page (an invite to Orwell opens it, 1.4.5) reads these.
    ;(base.social as unknown as Record<string, unknown>)["deafChannels"] ??= async () => []
    if (escolher) base.session.escolherSalaComum = escolher
    return base
  }

  async function abrir(bridge: EnclaveBridge): Promise<void> {
    render(<App bridge={bridge} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    await ligar()
    await act(async () => {
      await Promise.resolve()
    })
  }

  /** The "Join with a link" dialog, the door to any community. */
  async function abrirEntrada(): Promise<void> {
    await screen.findAllByText(/lagar/)
    await userEvent.setup().click(screen.getByRole("button", { name: strings.sidebar.joinWithLink }))
    await screen.findByRole("heading", { name: strings.prompts.joinTitle })
  }

  it("fora do canal comum, a coluna não tem o botão; o diálogo de entrar tem, e entra com a escolha", async () => {
    const escolher = vi.fn(async () => ({ ok: true }))
    await abrir(ponteCom([LAGAR], escolher))
    await screen.findAllByText(/lagar/)
    expect(screen.queryByRole("button", { name: strings.sidebar.entrarNoCanalOficial })).toBeNull()
    await abrirEntrada()
    await userEvent.setup().click(screen.getByRole("button", { name: strings.sidebar.entrarNoCanalOficial }))
    expect(escolher).toHaveBeenCalledWith(true)
    // The dialog closes: the channel shows in the list when the entry succeeds.
    expect(screen.queryByRole("heading", { name: strings.prompts.joinTitle })).toBeNull()
  })

  it("dentro do canal comum, não há botão", async () => {
    await abrir(ponteCom([COMUM, LAGAR], vi.fn(async () => ({ ok: true }))))
    await abrirEntrada()
    expect(screen.queryByRole("button", { name: strings.sidebar.entrarNoCanalOficial })).toBeNull()
  })

  /*
    The invite to Orwell (1.4.5, F4): the Orwell community's sheet gives a
    friend link (`/a#id`), and the Join dialog said "That link is not valid".
  */
  async function colarNoDialogo(link: string): Promise<void> {
    const user = userEvent.setup()
    await user.type(screen.getByLabelText(strings.prompts.joinLabel), `${link}{Enter}`)
  }

  it("um convite para o Orwell, de fora da comunidade: pergunta, entra e abre a pessoa (1.4.5)", async () => {
    const escolher = vi.fn(async () => ({ ok: true }))
    await abrir(ponteCom([LAGAR], escolher))
    await abrirEntrada()
    await colarNoDialogo("https://casa.pt/a#ana")
    expect(await screen.findByRole("heading", { name: strings.prompts.amigoEntrarTitulo })).toBeTruthy()
    expect(screen.queryByText(strings.prompts.joinInvalid)).toBeNull()
    await userEvent.setup().click(screen.getByRole("button", { name: strings.prompts.amigoEntrarSim }))
    expect(escolher).toHaveBeenCalledWith(true)
    expect(await screen.findAllByText(new RegExp(ANA.slice(1, 4)))).not.toHaveLength(0)
    expect(screen.queryByRole("heading", { name: strings.prompts.joinTitle })).toBeNull()
  })

  it("um convite para o Orwell, já dentro: não pergunta, abre a pessoa; um convite de outro servidor diz porquê (1.4.5)", async () => {
    const escolher = vi.fn(async () => ({ ok: true }))
    await abrir(ponteCom([COMUM, LAGAR], escolher))
    await abrirEntrada()
    await colarNoDialogo("https://casa.pt/a#ana")
    expect(screen.queryByRole("heading", { name: strings.prompts.amigoEntrarTitulo })).toBeNull()
    expect(screen.queryByText(strings.prompts.joinInvalid)).toBeNull()
    expect(escolher).not.toHaveBeenCalled()
    expect(screen.queryByRole("heading", { name: strings.prompts.joinTitle })).toBeNull()
    await abrirEntrada()
    await colarNoDialogo("https://outro.pt/a#ana")
    expect(await screen.findByText(strings.people.friendLinkOtherServer)).toBeTruthy()
  })

  it("um anfitrião sem a escolha não mostra o botão", async () => {
    await abrir(ponteCom([LAGAR]))
    await abrirEntrada()
    expect(screen.queryByRole("button", { name: strings.sidebar.entrarNoCanalOficial })).toBeNull()
  })
})

/*
  Older history in the public room (1.4.7, U2). The public room has no MLS
  group, so "Load older" asked the members for nothing: a newcomer saw the
  newest page and never the lines before it. Now the core pages back on the
  room's own log, behind the same bridge call (`loadOlderFromMembers`).
*/
describe("public room: a newcomer loads older lines (1.4.7, U2)", () => {
  const ANTES = Date.now() - 3_000_000
  const linha = (seq: number) => ({
    channel: COMUM,
    seq,
    sender: ANA,
    payload: { t: "message", id: `linha-${seq}`, sentAt: ANTES + seq * 1_000, body: `linha ${seq}`, attachments: [], links: [], mentions: [] },
  })

  /**
   * 260 lines in the room. The newcomer's device holds the newest page (61 to 260),
   * with an edit and a reaction to line 5 in it: they came before their target.
   */
  function ponteDoRecemChegado(older: (aoVivo: (message: ChatMessage) => void) => Promise<{ outcome: string; lines: number }>): EnclaveBridge {
    const base = ponte()
    let aoVivo: (message: ChatMessage) => void = () => {}
    const pagina = [
      ...Array.from({ length: 200 }, (_, i) => linha(61 + i)),
      { channel: COMUM, seq: 261, sender: ANA, payload: { t: "edit", id: "edicao-5", target: "linha-5", editedAt: ANTES + 261_000, body: "linha 5 editada" } },
      { channel: COMUM, seq: 262, sender: EU, payload: { t: "reaction", target: "linha-5", emoji: "👍", remove: false } },
    ]
    let maisAntigas = true
    base.channels.history = async (channel: string) => (channel === COMUM ? (pagina as unknown as Awaited<ReturnType<EnclaveBridge["channels"]["history"]>>) : [])
    base.channels.hasOlderFromMembers = async (channel: string) => channel === COMUM && maisAntigas
    base.channels.loadOlderFromMembers = async (channel: string) => {
      if (channel !== COMUM) return { outcome: "end", lines: 0 }
      const resultado = await older(aoVivo)
      if (resultado.outcome === "end" || resultado.outcome === "loaded") maisAntigas = resultado.outcome === "loaded"
      return resultado as never
    }
    base.on.message = (ouvir: (message: ChatMessage) => void) => {
      aoVivo = ouvir
      return () => {}
    }
    return base
  }

  async function abrirComum(bridge: EnclaveBridge): Promise<void> {
    render(<App bridge={bridge} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    await ligar()
    await act(async () => {
      await Promise.resolve()
    })
    await screen.findAllByText(/lagar/)
    const canal = [...document.querySelectorAll(".channel-row")].find((row) => /orwell/i.test(row.textContent ?? ""))
    if (!canal) throw new Error(`no public room row in: ${[...document.querySelectorAll(".channel-row")].map((row) => row.textContent).join(" | ")}`)
    await act(async () => {
      ;(canal.querySelector("button") as HTMLElement).click()
      await new Promise((r) => setTimeout(r, 50))
    })
  }

  /** jsdom does no layout: the reader scrolls to the top by hand, where the button is. */
  function subirAteAoPrincipio(): void {
    const el = document.querySelector(".timeline") as HTMLElement
    Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 800 })
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 100_000 })
    act(() => {
      el.scrollTop = 99_200
      fireEvent.scroll(el)
    })
    for (let volta = 0; volta < 20; volta++) {
      act(() => {
        el.scrollTop = 0
        fireEvent.scroll(el)
      })
    }
  }

  async function carregarAntigas(): Promise<void> {
    subirAteAoPrincipio()
    const botao = screen.getByRole("button", { name: strings.chat.loadOlder })
    await act(async () => {
      botao.click()
      await new Promise((r) => setTimeout(r, 100))
    })
  }

  /** The "linha N" lines the room draws (the first line of a run also carries the name and the time). */
  const corpos = (): Set<string> =>
    new Set([...document.querySelectorAll(".timeline .message-body")].map((corpo) => /linha \d+( editada)?/.exec(corpo.textContent ?? "")?.[0] ?? ""))

  it("260 lines: the newcomer taps Load older until the oldest line shows, edited, with its reaction", async () => {
    const pedidos: number[] = []
    await abrirComum(
      ponteDoRecemChegado(async (aoVivo) => {
        pedidos.push(1)
        // The core pages back on the room's log: the 60 oldest lines arrive as messages.
        for (let seq = 1; seq <= 60; seq++) aoVivo(linha(seq) as unknown as ChatMessage)
        await new Promise((r) => setTimeout(r, 50))
        return { outcome: "loaded", lines: 60 }
      }),
    )
    // The seed is the newest 100 lines; the vault holds 100 more; then the room's log.
    for (let toque = 0; toque < 4 && !corpos().has("linha 1"); toque++) await carregarAntigas()
    expect(pedidos.length).toBeGreaterThan(0)
    subirAteAoPrincipio()
    const vistas = corpos()
    expect(vistas.has("linha 1")).toBe(true)
    expect(vistas.has("linha 60")).toBe(true)
    expect(vistas.has("linha 260")).toBe(true)
    // The edit and the reaction came before their target, and apply to it now.
    expect(vistas.has("linha 5 editada")).toBe(true)
    expect(vistas.has("linha 5")).toBe(false)
    const cinco = [...document.querySelectorAll(".timeline .message")].find((m) => m.getAttribute("data-mensagem") === "linha-5")
    expect([...(cinco?.querySelectorAll(".reaccao:not(.reaccao-mais)") ?? [])].map((ficha) => (ficha.textContent ?? "").replace(/\s+/g, ""))).toEqual(["👍1"])
  })

  it("a page back that fails says so with its code, and the button stays", async () => {
    await abrirComum(ponteDoRecemChegado(async () => ({ outcome: "failed", lines: 0 })))
    for (let toque = 0; toque < 3; toque++) await carregarAntigas()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100))
    })
    expect(document.body.textContent).toContain("842")
    expect(screen.getByRole("button", { name: strings.chat.loadOlder })).toBeTruthy()
  })
})

/*
  A member with no known name in the public room (1.4.7, addendum to step 8).
  Nobody answered for them: they never chose a name, or their owner's app does
  not answer. The screen never shows a blank or the long address: it shows the
  first word of the address, with the neutral "From the address" mark, in the
  member list, on their messages and in mentions. It does not say which of the
  two cases it is.
*/
describe("public room: a member with no known name (1.4.7, step 8)", () => {
  const DOLPOTOR = "@dolpotor-quelmo-faril-vintor:casa.pt"
  const MILSINDA = "@milsinda-odreto-viddyvox-pofletum:casa.pt"

  it("shows the first word of the address with the mark in the member list, the message and the mention; never the long address", async () => {
    const base = ponte()
    base.channels.members = async (channel: string) => (channel === COMUM ? [EU, DOLPOTOR, MILSINDA] : [EU, ANA])
    const linha = {
      channel: COMUM,
      seq: 1,
      sender: DOLPOTOR,
      payload: { t: "message", id: "linha-1", sentAt: Date.now() - 60_000, body: `bom dia ${MILSINDA}`, attachments: [], links: [], mentions: [MILSINDA] },
    }
    base.channels.history = async (channel: string) => (channel === COMUM ? ([linha] as unknown as Awaited<ReturnType<EnclaveBridge["channels"]["history"]>>) : [])
    render(<App bridge={base} />)
    await screen.findByRole("button", { name: strings.rail.chat })
    await ligar()
    await act(async () => {
      await Promise.resolve()
    })
    await screen.findAllByText(/lagar/)
    const canal = [...document.querySelectorAll(".channel-row")].find((row) => /orwell/i.test(row.textContent ?? ""))
    await act(async () => {
      ;(canal?.querySelector("button") as HTMLElement).click()
      await new Promise((r) => setTimeout(r, 50))
    })
    await screen.findByText(strings.members.openChannel)

    const marcados = (raiz: ParentNode): string[] => [...raiz.querySelectorAll<HTMLElement>(".nome-do-endereco")].map((el) => el.textContent ?? "")
    // Member list.
    const lista = document.querySelector(".member-list") as HTMLElement | null
    expect(lista).not.toBeNull()
    expect(marcados(lista!)).toEqual(expect.arrayContaining(["Dolpotor", "Milsinda"]))
    for (const el of lista!.querySelectorAll<HTMLElement>(".nome-do-endereco")) expect(el.getAttribute("title")).toBe(strings.profile.nomeDoEndereco)
    // The message author.
    const autor = document.querySelector<HTMLElement>(".timeline .author")
    expect(autor?.textContent).toBe("Dolpotor")
    expect(autor?.querySelector(".nome-do-endereco")?.textContent).toBe("Dolpotor")
    // The mention.
    const mencao = document.querySelector<HTMLElement>(".timeline .mention")
    expect(mencao?.textContent).toBe("@Milsinda")
    expect(mencao?.querySelector(".nome-do-endereco")?.textContent).toBe("Milsinda")
    // Never blank, never the long address, and no "did not answer" of any kind.
    expect(document.body.textContent).not.toContain(DOLPOTOR)
    expect(document.body.textContent).not.toContain(MILSINDA)
    expect(document.body.textContent).not.toContain("dolpotor-quelmo")
  })
})
