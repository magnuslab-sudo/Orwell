import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

afterEach(cleanup)

/**
 * The invite in the Orwell community when it is the public room (1.4.4), and
 * invites everywhere else.
 *
 * The public room has no MLS group: everyone joins it at sign-up, so the core
 * says no to `mayInvite` there (1.4.3) and an invite cannot be a seat in a
 * group. 1.4.3 took the button away; 1.4.4 makes invites work there instead:
 * the button is back, for anyone in the room, and the sheet gives the link to
 * Orwell (the account's friend link), never the address form or a channel
 * link the server would refuse.
 *
 * And the other side, which matters as much: in any other channel the sheet
 * still opens and still makes an invite.
 */

const EU = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const COMUM = "!comum:casa.pt"
const LAGAR = "!lagar:casa.pt"
const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")

interface Bancada {
  bridge: EnclaveBridge
  /** Channels where `mayInvite` answers no. Mutable: the test flips answers. */
  recusa: Set<string>
  create: ReturnType<typeof vi.fn>
  list: ReturnType<typeof vi.fn>
  invite: ReturnType<typeof vi.fn>
  /** The connection opens: the shell asks which channel is the common one. */
  ligar: () => void
  /** Draws the app again without touching `mayInvite`: a presence event. */
  redesenhar: () => void
}

function bancada(recusaInicial: string[] = [COMUM]): Bancada {
  const recusa = new Set(recusaInicial)
  const create = vi.fn(async (canal: string) => `enclave://join/casa.pt/${encodeURIComponent(canal)}#codigo`)
  const list = vi.fn(async () => [])
  const invite = vi.fn(async () => ({ ok: true }))
  let presenca: ((event: { address: string; online: boolean }) => void) | null = null
  let online = false
  let ligacao: ((payload: unknown) => void) | null = null
  const bridge = {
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
      // What the server announced in `hello.ok`: the Orwell community.
      commonRoom: async () => COMUM,
    },
    channels: {
      list: async () => [COMUM, LAGAR],
      create: async () => ({ ok: true }),
      invite,
      channelInvites: async () => [],
      acceptChannelInvite: async () => ({ ok: true }),
      declineChannelInvite: async () => ({ ok: true }),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [EU, ANA],
      history: async () => [],
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      // Read on every draw, like the desktop's cached read: the answer is
      // whatever the set says at that moment.
      mayInvite: (canal: string) => !recusa.has(canal),
    },
    invites: {
      create,
      redeem: async () => ({ ok: true }),
      list,
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: async () => ({ ok: true }),
      acceptFriend: async () => ({ ok: true }),
      declineFriend: async () => ({ ok: true }),
      unfriend: async () => ({ ok: true }),
      repairInvite: async () => ({ invited: true, outcome: "invited" }),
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
        ligacao = handler
        return () => {}
      },
      channels: () => () => {},
      presence: (handler: (event: { address: string; online: boolean }) => void) => {
        presenca = handler
        return () => {}
      },
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
  return {
    bridge,
    recusa,
    create,
    list,
    invite,
    ligar: () => act(() => ligacao?.({ state: "online" })),
    redesenhar: () => {
      online = !online
      act(() => presenca?.({ address: ANA, online }))
    },
  }
}

const linhaDoCanal = (padrao: RegExp): HTMLElement => {
  const linha = [...document.querySelectorAll(".channel-row")].find((row) => padrao.test(row.textContent ?? ""))
  return linha?.querySelector("button") as HTMLElement
}

const folhaAberta = (): HTMLElement | null => document.querySelector(".convidar")
const folhaDoOrwell = (): HTMLElement | null => document.querySelector(".convidar-orwell")
/** The friend link of `EU` on `casa.pt`, short form. */
const LIGACAO_DO_ORWELL = "https://casa.pt/a#eu"

/** The sheet of the Orwell community: the link to Orwell, nothing to mint, no address form. */
function eAFolhaDoOrwell(b: Bancada): void {
  const folha = folhaDoOrwell() as HTMLElement
  expect(folha).toBeTruthy()
  expect(within(folha).getByRole("heading", { name: strings.convidar.orwellTitulo })).toBeTruthy()
  expect((within(folha).getByLabelText(strings.convidar.orwellLigacao) as HTMLInputElement).value).toBe(LIGACAO_DO_ORWELL)
  expect(within(folha).getByRole("button", { name: strings.invite.copyLink })).toBeTruthy()
  expect(screen.queryByRole("group", { name: strings.convidar.modosLabel })).toBeNull()
  expect(screen.queryByRole("button", { name: strings.invite.createLink })).toBeNull()
  expect(chamadasPara(b.create, COMUM)).toBe(0)
  expect(chamadasPara(b.invite, COMUM)).toBe(0)
}

async function arrancar(b: Bancada): Promise<void> {
  render(<App bridge={b.bridge} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await waitFor(() => expect(linhaDoCanal(/lagar/)).toBeTruthy())
  b.ligar()
  await act(async () => {})
}

/** From the channel menu to the sheet, in link mode (the mode that lists and mints). */
async function abrirFolhaPeloMenu(user: ReturnType<typeof userEvent.setup>, padrao: RegExp): Promise<void> {
  fireEvent.contextMenu(linhaDoCanal(padrao))
  await user.click(screen.getByRole("menuitem", { name: strings.menu.invite }))
  const modos = screen.getByRole("group", { name: strings.convidar.modosLabel })
  await user.click(within(modos).getByRole("button", { name: strings.convidar.modoLink }))
}

const chamadasPara = (fn: ReturnType<typeof vi.fn>, canal: string): number =>
  fn.mock.calls.filter((args) => args[0] === canal).length

describe("convidar na sala pública", () => {
  it("a coluna de membros da sala pública tem o botão de convidar, e ele abre o link para o Orwell", async () => {
    const b = bancada()
    await arrancar(b)
    fireEvent.click(linhaDoCanal(/orwell/i))
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(strings.members.inviteSomeone) }))
    await waitFor(() => expect(folhaDoOrwell()).toBeTruthy())
    eAFolhaDoOrwell(b)
    expect(chamadasPara(b.list, COMUM)).toBe(0)
  })

  it('o menu da sala pública tem "Convidar", e abre o link para o Orwell', async () => {
    const user = userEvent.setup()
    const b = bancada()
    await arrancar(b)
    fireEvent.contextMenu(linhaDoCanal(/orwell/i))
    await user.click(screen.getByRole("menuitem", { name: strings.menu.invite }))
    await waitFor(() => expect(folhaDoOrwell()).toBeTruthy())
    eAFolhaDoOrwell(b)
  })

  it("uma folha aberta passa a dar o link para o Orwell quando a sala fica pública", async () => {
    const user = userEvent.setup()
    // The room still answers yes when the sheet opens (the cached read before
    // the core learns the room is the public one).
    const b = bancada([])
    await arrancar(b)
    await abrirFolhaPeloMenu(user, /orwell/i)
    expect(folhaAberta()).toBeTruthy()
    expect(folhaDoOrwell()).toBeNull()

    b.recusa.add(COMUM)
    b.redesenhar()

    await waitFor(() => expect(folhaDoOrwell()).toBeTruthy())
    const antes = { create: chamadasPara(b.create, COMUM), invite: chamadasPara(b.invite, COMUM) }
    expect(screen.queryByRole("button", { name: strings.invite.createLink })).toBeNull()
    expect(screen.queryByRole("group", { name: strings.convidar.modosLabel })).toBeNull()
    b.redesenhar()
    expect(chamadasPara(b.create, COMUM)).toBe(antes.create)
    expect(chamadasPara(b.invite, COMUM)).toBe(antes.invite)
    expect(antes.invite).toBe(0)
  })

  it("a lista de canais do menu de uma pessoa não traz a sala pública", async () => {
    const user = userEvent.setup()
    const b = bancada()
    await arrancar(b)
    fireEvent.click(linhaDoCanal(/lagar/))
    const membro = await waitFor(() => {
      const linha = [...document.querySelectorAll(".member-list li")].find((li) => /ana/i.test(li.textContent ?? ""))
      expect(linha).toBeTruthy()
      return linha as HTMLElement
    })
    fireEvent.contextMenu(membro.querySelector("button") ?? membro)
    await user.click(await screen.findByRole("menuitem", { name: strings.userMenu.inviteToRoom }))
    const lista = document.querySelector(".room-pick-list") as HTMLElement
    const nomes = [...lista.querySelectorAll("button")].map((botao) => botao.textContent ?? "")
    expect(nomes.some((nome) => /lagar/.test(nome))).toBe(true)
    expect(nomes.some((nome) => /orwell/i.test(nome))).toBe(false)
  })

  it("noutra comunidade a folha abre e faz o convite", async () => {
    const user = userEvent.setup()
    const b = bancada()
    await arrancar(b)
    await abrirFolhaPeloMenu(user, /lagar/)
    await user.click(screen.getByRole("button", { name: strings.invite.createLink }))
    await waitFor(() => expect(chamadasPara(b.create, LAGAR)).toBe(1))
    expect(folhaAberta()).toBeTruthy()
  })

  it("uma resposta que passa de não para sim não fecha a folha", async () => {
    // The desktop's cached read starts at no and turns yes once the host
    // answers. Here the sheet is asked for in that window: the menu was drawn
    // on a yes, the answer reads no when the entry is pressed, and then yes.
    const b = bancada([])
    await arrancar(b)
    fireEvent.contextMenu(linhaDoCanal(/lagar/))
    const entrada = screen.getByRole("menuitem", { name: strings.menu.invite })
    b.recusa.add(LAGAR)
    // A bare click: a pointer sequence would draw the menu again first.
    fireEvent.click(entrada)
    await act(async () => {})
    expect(entrada.textContent).toBe(strings.menu.invite)

    b.recusa.delete(LAGAR)
    b.redesenhar()

    await waitFor(() => expect(folhaAberta()).toBeTruthy())
    b.redesenhar()
    expect(folhaAberta()).toBeTruthy()
  })
})
