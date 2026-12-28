import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge, ExploreState } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/*
  T61 (Explore plan, section 1.4): removing the admin role from the person who signed the
  community's Explore listing asks first. With a free slot, the listing is published again
  under this account before the role goes. At the cap of 4, the person is warned that the
  community leaves Explore unless another administrator publishes it again. Anyone else, no
  listing, or no Explore: no question, as before. Expelling the signer says the same and
  re-signs the same way.
*/

afterEach(cleanup)

const MY_FEED = moradaDeTeste("mural eu", "casa.pt")
const ME = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const CHANNEL = "!lagar:casa.pt"
const WHEN = 1_700_000_000_000

interface Options {
  /** The listing's state, as `stateOf` answers. Null: the community is private. */
  estado: ExploreState | null
  /** `freeSlots` of this account. */
  livres: number
  /** The server announces Explore. */
  explorar?: boolean
}

function makeBridge(options: Options, refs: { emit: ((message: unknown) => void) | null; connection: ((p: unknown) => void) | null }) {
  const ordem: string[] = []
  const setAdmin = vi.fn(async (_c: string, _who: string, _on: boolean) => {
    ordem.push("setAdmin")
    return { ok: true }
  })
  const expel = vi.fn(async (_c: string, _who: string) => {
    ordem.push("expel")
    return { ok: true }
  })
  const ban = vi.fn(async (_c: string, _who: string, _on?: boolean) => {
    ordem.push("ban")
    return { ok: true }
  })
  const beforeRoleChange = vi.fn(async (_c: string, _who: string, _papeis: readonly string[]) => {
    ordem.push("beforeRoleChange")
    return "resigned" as const
  })
  const stateOf = vi.fn(async (_c: string) => options.estado)
  const bridge = {
    vault: {
      status: async () => ({ exists: true, supportsOsProtection: true }),
      unlock: async () => ({ ok: true }),
      create: async () => ({ ok: true }),
      lock: async () => ({ ok: true }),
      destroy: async () => ({ ok: true }),
    },
    identity: {
      load: async () => ({ address: ME, accountId: "eu" }),
      create: async () => ({ address: ME, accountId: "eu" }),
    },
    session: {
      connect: async () => ({ ok: true }),
      capabilities: async () => ["mls"],
      setVisible: async () => ({ ok: true }),
    },
    channels: {
      list: async () => [CHANNEL],
      create: async () => ({ ok: true }),
      invite: async () => ({ ok: true }),
      channelInvites: async () => [],
      acceptChannelInvite: vi.fn(async () => ({ ok: true })),
      declineChannelInvite: vi.fn(async () => ({ ok: true })),
      send: async () => ({ ok: true }),
      typing: async () => ({ ok: true }),
      buzz: async () => ({ ok: true }),
      members: async () => [ME, ANA],
      history: async () => [],
      forget: async () => ({ ok: true }),
      safetyNumber: async () => null,
      rooms: () => [{ room: "geral", name: "Geral", category: "", kind: "text", position: 1 }],
      meta: () => null,
      setMeta: async () => ({ ok: true }),
      mayEdit: () => true,
      founder: () => ME,
      admins: () => [ANA],
      roles: () => [],
      rolesFor: () => [],
      mayManageRoles: () => true,
      mayExpel: () => true,
      expel,
      setAdmin,
      mayBan: () => true,
      ban,
    },
    invites: {
      create: async () => "enclave://join/x/y#z",
      redeem: async () => ({ ok: true }),
      list: async () => [],
      revoke: async () => ({ ok: true }),
    },
    social: {
      post: async () => ({ ok: true }),
      acceptFollower: vi.fn(async () => ({ ok: true })),
      acceptFriend: vi.fn(async () => ({ ok: true })),
      declineFriend: vi.fn(async () => ({ ok: true })),
      unfriend: vi.fn(async () => ({ ok: true })),
      repairInvite: async () => ({ invited: true }),
      deadWelcomes: async () => [],
      feedChannel: async () => MY_FEED,
      deafChannels: async () => [],
    },
    profile: {
      get: async () => ({ displayName: "Vera", donations: [] }),
      set: async () => ({ ok: true }),
      directory: async () => ({ [ANA]: { displayName: "Ana", donations: [] } }),
    },
    notifications: { list: async () => [], save: async () => ({ ok: true }) },
    explore: {
      available: async () => options.explorar !== false,
      index: async () => ({ listings: [], rejected: 0 }),
      join: async () => "",
      canManage: async () => true,
      stateOf,
      freeSlots: async () => options.livres,
      publish: async () => ({ ok: true }),
      withdraw: async () => ({ ok: true }),
      linkCreate: async () => "",
      linkJoin: async () => "",
      linkRevoke: async () => ({ ok: true }),
      links: async () => [],
      report: async () => ({ ok: true }),
      beforeRoleChange,
      listedStates: async () => ({}),
    },
    on: {
      message: (handler: (message: unknown) => void) => {
        refs.emit = handler
        return () => {
          refs.emit = null
        }
      },
      epoch: () => () => {},
      status: () => () => {},
      connection: (handler: (payload: unknown) => void) => {
        refs.connection = handler
        return () => {
          refs.connection = null
        }
      },
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: () => () => {},
    },
    call: { on: () => () => {}, setMuted: () => {} },
  }
  return { bridge: bridge as unknown as EnclaveBridge, setAdmin, expel, ban, beforeRoleChange, stateOf, ordem }
}

async function openApp(options: Options) {
  const refs: { emit: ((message: unknown) => void) | null; connection: ((p: unknown) => void) | null } = { emit: null, connection: null }
  const feito = makeBridge(options, refs)
  const user = userEvent.setup()
  render(<App bridge={feito.bridge} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await act(async () => {
    refs.connection?.({ state: "online" })
    await Promise.resolve()
  })
  await user.click(screen.getByRole("button", { name: strings.rail.chat }))
  await act(async () => {
    refs.emit?.({ channel: CHANNEL, seq: 1, sender: ANA, payload: { t: "profile", displayName: "Ana", updatedAt: 1 } })
    refs.emit?.({ channel: CHANNEL, seq: 2, sender: ANA, payload: { t: "message", id: "m-ana-1", sentAt: WHEN, body: "olá" } })
    await Promise.resolve()
  })
  return { user, ...feito }
}

const memberList = (): HTMLElement => document.querySelector(".member-list") as HTMLElement
const listada = (signer: string): ExploreState => ({ estado: "visivel", signer, publicadoEm: WHEN })

async function removerAdmin(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
  await user.click(await screen.findByRole("menuitem", { name: strings.userMenu.dropAdmin }))
}

describe("T61: removing the admin role from the person who signed the Explore listing", () => {
  it("with a free slot: asks, says the community is published again under this account, then re-signs BEFORE the role goes", async () => {
    const { user, setAdmin, beforeRoleChange, ordem } = await openApp({ estado: listada(ANA), livres: 2 })
    await removerAdmin(user)
    const pergunta = await screen.findByRole("alertdialog")
    expect(pergunta.textContent).toContain(strings.explore.signerDemoteResign("Ana"))
    expect(setAdmin).not.toHaveBeenCalled()
    await user.click(within(pergunta).getByRole("button", { name: strings.userMenu.dropAdmin }))
    await waitFor(() => expect(setAdmin).toHaveBeenCalledWith(CHANNEL, ANA, false))
    expect(beforeRoleChange).toHaveBeenCalledWith(CHANNEL, ANA, [])
    expect(ordem).toEqual(["beforeRoleChange", "setAdmin"])
  })

  it("at the cap of 4: warns the community leaves Explore unless another administrator publishes it again; confirming only removes the role", async () => {
    const { user, setAdmin, beforeRoleChange } = await openApp({ estado: listada(ANA), livres: 0 })
    await removerAdmin(user)
    const pergunta = await screen.findByRole("alertdialog")
    expect(pergunta.textContent).toContain(strings.explore.signerDemoteLimit("Ana"))
    await user.click(within(pergunta).getByRole("button", { name: strings.userMenu.dropAdmin }))
    await waitFor(() => expect(setAdmin).toHaveBeenCalledWith(CHANNEL, ANA, false))
    expect(beforeRoleChange).not.toHaveBeenCalled()
  })

  it("Cancel: nothing happens", async () => {
    const { user, setAdmin, beforeRoleChange } = await openApp({ estado: listada(ANA), livres: 2 })
    await removerAdmin(user)
    const pergunta = await screen.findByRole("alertdialog")
    await user.click(within(pergunta).getByRole("button", { name: strings.confirmar.cancelar }))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(setAdmin).not.toHaveBeenCalled()
    expect(beforeRoleChange).not.toHaveBeenCalled()
  })

  it("someone else signed the listing: no question, the role goes as before", async () => {
    const { user, setAdmin, beforeRoleChange } = await openApp({ estado: listada(ME), livres: 2 })
    await removerAdmin(user)
    await waitFor(() => expect(setAdmin).toHaveBeenCalledWith(CHANNEL, ANA, false))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(beforeRoleChange).not.toHaveBeenCalled()
  })

  it("no listing: no question", async () => {
    const { user, setAdmin } = await openApp({ estado: null, livres: 2 })
    await removerAdmin(user)
    await waitFor(() => expect(setAdmin).toHaveBeenCalledWith(CHANNEL, ANA, false))
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("Explore off on this server: no question and no listing request", async () => {
    const { user, setAdmin, stateOf } = await openApp({ estado: listada(ANA), livres: 2, explorar: false })
    await removerAdmin(user)
    await waitFor(() => expect(setAdmin).toHaveBeenCalledWith(CHANNEL, ANA, false))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(stateOf).not.toHaveBeenCalled()
  })

  it("expelling the signer: the sheet says the community is published again under this account, and re-signs before the expel", async () => {
    const { user, expel, beforeRoleChange, ordem } = await openApp({ estado: listada(ANA), livres: 2 })
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await user.click(await screen.findByRole("menuitem", { name: strings.userMenu.expel }))
    expect(await screen.findByText(strings.explore.signerExpelResign("Ana"))).toBeTruthy()
    await user.type(screen.getByLabelText(strings.userMenu.expelConfirmLabel("Ana")), "Ana")
    await user.click(screen.getByRole("button", { name: strings.userMenu.expelConfirm }))
    await waitFor(() => expect(expel).toHaveBeenCalledWith(CHANNEL, ANA))
    expect(beforeRoleChange).toHaveBeenCalledWith(CHANNEL, ANA, [])
    expect(ordem).toEqual(["beforeRoleChange", "expel"])
  })

  it("expelling the signer at the cap: the sheet warns, and only expels", async () => {
    const { user, expel, beforeRoleChange } = await openApp({ estado: listada(ANA), livres: 0 })
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await user.click(await screen.findByRole("menuitem", { name: strings.userMenu.expel }))
    expect(await screen.findByText(strings.explore.signerExpelLimit("Ana"))).toBeTruthy()
    await user.type(screen.getByLabelText(strings.userMenu.expelConfirmLabel("Ana")), "Ana")
    await user.click(screen.getByRole("button", { name: strings.userMenu.expelConfirm }))
    await waitFor(() => expect(expel).toHaveBeenCalledWith(CHANNEL, ANA))
    expect(beforeRoleChange).not.toHaveBeenCalled()
  })

  it("banning the signer says the same, and re-signs before the ban (L-4)", async () => {
    const { user, ban, beforeRoleChange, ordem } = await openApp({ estado: listada(ANA), livres: 2 })
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await user.click(await screen.findByRole("menuitem", { name: strings.userMenu.ban }))
    expect(await screen.findByText(strings.explore.signerBanResign("Ana"))).toBeTruthy()
    await user.type(screen.getByLabelText(strings.userMenu.banConfirmLabel("Ana")), "Ana")
    await user.click(screen.getByRole("button", { name: strings.userMenu.banConfirm }))
    await waitFor(() => expect(ban).toHaveBeenCalledWith(CHANNEL, ANA, true))
    expect(beforeRoleChange).toHaveBeenCalledWith(CHANNEL, ANA, [])
    expect(ordem).toEqual(["beforeRoleChange", "ban"])
  })
})
