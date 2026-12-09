import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge, ExploreState } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/*
  T62 (Explore plan): a member who is not founder or administrator of a community listed in
  Explore sees one line, "This community is public in Explore.", at the top of the members
  panel, under the count: the line is about who can see the members, so it sits on the list
  of members. And one bell notice per community, once per device: the community is now public
  in Explore, and anyone with the link can see who the members are. The listing state of all
  communities comes in one request (`listedStates`).
*/

afterEach(cleanup)
beforeEach(() => {
  try {
    localStorage.clear()
  } catch {
    // No storage in this environment: the test still runs.
  }
})

const MY_FEED = moradaDeTeste("mural eu", "casa.pt")
const ME = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const CHANNEL = "!lagar:casa.pt"
const WHEN = 1_700_000_000_000

interface Options {
  /** What `listedStates` answers. */
  listadas: Record<string, ExploreState>
  /** This account is an administrator of the community. */
  admin?: boolean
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
  const beforeRoleChange = vi.fn(async (_c: string, _who: string, _papeis: readonly string[]) => {
    ordem.push("beforeRoleChange")
    return "resigned" as const
  })
  const stateOf = vi.fn(async (_c: string) => null)
  const listedStates = vi.fn(async (_canais: readonly string[]) => options.listadas)
  const save = vi.fn(async (_lista: unknown) => ({ ok: true }))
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
      meta: () => ({ name: "O Lagar", updatedAt: 1 }),
      setMeta: async () => ({ ok: true }),
      mayEdit: () => true,
      founder: () => ANA,
      admins: () => (options.admin ? [ME] : []),
      roles: () => [],
      rolesFor: () => [],
      mayManageRoles: () => options.admin === true,
      mayExpel: () => options.admin === true,
      expel,
      setAdmin,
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
    notifications: { list: async () => [], save },
    explore: {
      available: async () => options.explorar !== false,
      index: async () => ({ listings: [], rejected: 0 }),
      join: async () => "",
      canManage: async () => true,
      stateOf,
      freeSlots: async () => 4,
      publish: async () => ({ ok: true }),
      withdraw: async () => ({ ok: true }),
      linkCreate: async () => "",
      linkJoin: async () => "",
      linkRevoke: async () => ({ ok: true }),
      links: async () => [],
      report: async () => ({ ok: true }),
      beforeRoleChange,
      listedStates,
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
  return { bridge: bridge as unknown as EnclaveBridge, listedStates, save, ordem, setAdmin, expel, beforeRoleChange }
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

const membros = (): HTMLElement => document.querySelector("aside.members") as HTMLElement
const listada: ExploreState = { estado: "visivel", signer: ANA, publicadoEm: WHEN }

type Guardado = { kind: string; channel?: string }
const avisosDoExplorar = (save: ReturnType<typeof vi.fn>): Guardado[] => {
  const ultima = save.mock.calls.at(-1)?.[0] as Guardado[] | undefined
  return (ultima ?? []).filter((n) => n.kind === "explore-public")
}

describe("T62: a member of a community listed in Explore", () => {
  it("sees the line in the members panel and gets one bell notice that says who can see the members", async () => {
    const { user, listedStates, save } = await openApp({ listadas: { [CHANNEL]: listada } })
    await waitFor(() => expect(listedStates).toHaveBeenCalled())
    expect(listedStates.mock.calls[0]![0]).toContain(CHANNEL)
    expect(await within(membros()).findByText(strings.explore.publicNotice)).toBeTruthy()
    await waitFor(() => expect(avisosDoExplorar(save)).toHaveLength(1))
    expect(avisosDoExplorar(save)[0]!.channel).toBe(CHANNEL)
    await user.click(screen.getByRole("button", { name: strings.notifCenter.bellWithCount(1) }))
    expect(document.querySelector(".notif-list")?.textContent).toContain(strings.explore.publicBell("O Lagar"))
  })

  it("once per device: opened again, the line stays but no second notice comes", async () => {
    const primeira = await openApp({ listadas: { [CHANNEL]: listada } })
    await waitFor(() => expect(avisosDoExplorar(primeira.save)).toHaveLength(1))
    cleanup()
    const segunda = await openApp({ listadas: { [CHANNEL]: listada } })
    await waitFor(() => expect(segunda.listedStates).toHaveBeenCalled())
    expect(await within(membros()).findByText(strings.explore.publicNotice)).toBeTruthy()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(avisosDoExplorar(segunda.save)).toHaveLength(0)
  })

  it("an administrator sees no line and gets no notice: they manage it in the properties", async () => {
    const { listedStates, save } = await openApp({ listadas: { [CHANNEL]: listada }, admin: true })
    await waitFor(() => expect(listedStates).toHaveBeenCalled())
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(within(membros()).queryByText(strings.explore.publicNotice)).toBeNull()
    expect(avisosDoExplorar(save)).toHaveLength(0)
  })

  it("a private community: no line, no notice", async () => {
    const { listedStates, save } = await openApp({ listadas: {} })
    await waitFor(() => expect(listedStates).toHaveBeenCalled())
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(within(membros()).queryByText(strings.explore.publicNotice)).toBeNull()
    expect(avisosDoExplorar(save)).toHaveLength(0)
  })

  it("a listing that is hidden or contested is not public: no line", async () => {
    const { listedStates } = await openApp({ listadas: { [CHANNEL]: { ...listada, estado: "contestado" } } })
    await waitFor(() => expect(listedStates).toHaveBeenCalled())
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(within(membros()).queryByText(strings.explore.publicNotice)).toBeNull()
  })

  it("Explore off on this server: no request at all", async () => {
    const { listedStates } = await openApp({ listadas: { [CHANNEL]: listada }, explorar: false })
    await within(membros()).findByText("Ana")
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(listedStates).not.toHaveBeenCalled()
    expect(within(membros()).queryByText(strings.explore.publicNotice)).toBeNull()
  })
})
