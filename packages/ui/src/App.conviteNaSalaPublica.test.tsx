import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

afterEach(cleanup)

/**
 * No invite in the public common room, and invites everywhere else (1.4.3).
 *
 * The public room has no MLS group: everyone joins at sign-up, so there is no
 * one to invite and nothing an invite could carry. The core already says so
 * (`Session.may(channel, "convidar")` is false there, and the bridge's
 * `mayInvite` asks it). What this file measures is the shell: every door to
 * the invite sheet asks the same question, and a sheet already open closes
 * when the answer turns to no, instead of offering a link and an address form
 * that the server would refuse.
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
      commonRoom: async () => COMUM,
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
      connection: () => () => {},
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

async function arrancar(b: Bancada): Promise<void> {
  render(<App bridge={b.bridge} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await waitFor(() => expect(linhaDoCanal(/lagar/)).toBeTruthy())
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
  it("uma folha aberta fecha quando a sala deixa de aceitar convites, e nada mais lhe é pedido", async () => {
    const user = userEvent.setup()
    // The room still answers yes when the sheet opens (the cached read before
    // the core learns the room is the public one).
    const b = bancada([])
    await arrancar(b)
    await abrirFolhaPeloMenu(user, /comum/)
    expect(folhaAberta()).toBeTruthy()
    await waitFor(() => expect(chamadasPara(b.list, COMUM)).toBeGreaterThan(0))

    b.recusa.add(COMUM)
    b.redesenhar()

    await waitFor(() => expect(folhaAberta()).toBeNull())
    const antes = { create: chamadasPara(b.create, COMUM), list: chamadasPara(b.list, COMUM), invite: chamadasPara(b.invite, COMUM) }
    // Nothing on screen to mint a link or send an address with.
    expect(screen.queryByRole("button", { name: strings.invite.createLink })).toBeNull()
    expect(screen.queryByRole("group", { name: strings.convidar.modosLabel })).toBeNull()
    b.redesenhar()
    expect(chamadasPara(b.create, COMUM)).toBe(antes.create)
    expect(chamadasPara(b.list, COMUM)).toBe(antes.list)
    expect(chamadasPara(b.invite, COMUM)).toBe(antes.invite)
    expect(antes.create).toBe(0)
    expect(antes.invite).toBe(0)
  })

  it("o botão da coluna de membros não abre a folha para a sala pública", async () => {
    // The button is drawn while the room still says yes; the answer turns to
    // no before anything draws again, and then the button is pressed.
    const b = bancada([])
    await arrancar(b)
    fireEvent.click(linhaDoCanal(/comum/))
    const botao = await screen.findByRole("button", { name: new RegExp(strings.members.inviteSomeone) })

    b.recusa.add(COMUM)
    fireEvent.click(botao)

    await act(async () => {})
    expect(folhaAberta()).toBeNull()
    expect(chamadasPara(b.list, COMUM)).toBe(0)
  })

  // Pins: these doors were already shut by the core fix (89ff1c94).

  it("a coluna de membros da sala pública não tem botão de convidar", async () => {
    const b = bancada()
    await arrancar(b)
    fireEvent.click(linhaDoCanal(/comum/))
    await screen.findByRole("button", { name: strings.chat.membersToggle })
    await act(async () => {})
    expect(screen.queryByRole("button", { name: new RegExp(strings.members.inviteSomeone) })).toBeNull()
  })

  it('o menu da sala pública não tem "Convidar"', async () => {
    const b = bancada()
    await arrancar(b)
    fireEvent.contextMenu(linhaDoCanal(/comum/))
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(0)
    expect(screen.queryByRole("menuitem", { name: strings.menu.invite })).toBeNull()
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
    expect(nomes.some((nome) => /comum/.test(nome))).toBe(false)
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
