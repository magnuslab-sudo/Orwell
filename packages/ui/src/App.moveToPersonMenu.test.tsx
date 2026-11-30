import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import { App, MOVER_CONFIRMA_EM_MS } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/*
  "Move to" in the person menu (1.3.30).

  Field report: the founder saw "Move to" in the sidebar voice list and on the
  call cards, but not in the member panel menu (right click or "⋯") nor in the
  menu of a message author (the profile page "⋯"). Those built the person menu
  with no `mover`. Now, when the person is in a voice room of that channel, they
  offer the same entries as the voice list, by the same per-room permission.
*/

afterEach(cleanup)

const MY_FEED = moradaDeTeste("mural eu", "casa.pt")
const ME = "@eu:casa.pt"
const ANA = "@ana:casa.pt"
const CHANNEL = "!lagar:casa.pt"
const WHEN = 1_700_000_000_000

interface Options {
  /** `mayMoveIn` answer. False: the founder lost the power (or it is someone else). */
  canMove: boolean
}

type Announcement = { channel: string; room: string; from: string; joined: boolean }

function makeBridge(
  options: Options,
  refs: { emit: ((message: unknown) => void) | null; voz: ((event: Announcement) => void) | null },
  moveVoice: ReturnType<typeof vi.fn>,
): EnclaveBridge {
  return {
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
      rooms: () => [
        { room: "praca", name: "Praça", category: "", kind: "voice", position: 1 },
        { room: "estudio", name: "Estúdio", category: "", kind: "voice", position: 2 },
      ],
      meta: () => null,
      setMeta: async () => ({ ok: true }),
      mayEdit: () => true,
      founder: () => ME,
      admins: () => [],
      roles: () => [],
      rolesFor: () => [],
      mayManageRoles: () => true,
      mayMoveIn: () => options.canMove,
      moveVoice: async (canal: string, quem: string, sala: string, de?: string) => {
        moveVoice(canal, quem, sala, de)
        return { ok: true }
      },
      disconnectVoice: async () => ({ ok: true }),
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
    on: {
      message: (handler: (message: unknown) => void) => {
        refs.emit = handler
        return () => {
          refs.emit = null
        }
      },
      epoch: () => () => {},
      status: () => () => {},
      connection: () => () => {},
      channels: () => () => {},
      presence: () => () => {},
      typing: () => () => {},
      buzz: () => () => {},
      callActivity: (handler: (event: Announcement) => void) => {
        refs.voz = handler
        return () => {
          refs.voz = null
        }
      },
    },
    call: { on: () => () => {}, setMuted: () => {} },
  } as unknown as EnclaveBridge
}

async function openApp(options: Options, anaInVoice: boolean) {
  const refs: { emit: ((message: unknown) => void) | null; voz: ((event: Announcement) => void) | null } = {
    emit: null,
    voz: null,
  }
  const moveVoice = vi.fn()
  const user = userEvent.setup()
  render(<App bridge={makeBridge(options, refs, moveVoice)} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await user.click(screen.getByRole("button", { name: strings.rail.chat }))
  const emit = async (message: unknown): Promise<void> => {
    await act(async () => {
      refs.emit?.(message)
      await Promise.resolve()
    })
  }
  await emit({ channel: CHANNEL, seq: 1, sender: ANA, payload: { t: "profile", displayName: "Ana", updatedAt: 1 } })
  await emit({ channel: CHANNEL, seq: 2, sender: ANA, payload: { t: "message", id: "m-ana-1", sentAt: WHEN, body: "olá" } })
  if (anaInVoice) {
    await act(async () => {
      refs.voz?.({ channel: CHANNEL, room: "praca", from: ANA, joined: true })
      await Promise.resolve()
    })
  }
  const anunciar = async (event: Announcement): Promise<void> => {
    await act(async () => {
      refs.voz?.(event)
      await Promise.resolve()
    })
  }
  return { user, moveVoice, anunciar }
}

const memberList = (): HTMLElement => document.querySelector(".member-list") as HTMLElement

describe("member panel menu: Move to", () => {
  it("right click on someone in a voice room offers Move to, and moving goes to the bridge", async () => {
    const { user, moveVoice } = await openApp({ canMove: true }, true)
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await user.click(await screen.findByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) }))
    await user.click(await screen.findByRole("menuitem", { name: "Estúdio" }))
    expect(moveVoice).toHaveBeenCalledWith(CHANNEL, ANA, "estudio", "praca")
  })

  it('the "⋯" on the row offers the same Move to, and Disconnect from the call', async () => {
    const { user } = await openApp({ canMove: true }, true)
    await within(memberList()).findByText("Ana")
    await user.click(within(memberList()).getByRole("button", { name: strings.people.rowMore("Ana") }))
    expect(await screen.findByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: strings.voiceMove.disconnect })).toBeTruthy()
  })

  it("not in a voice room: no Move to", async () => {
    const { user } = await openApp({ canMove: true }, false)
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await screen.findByRole("menuitem", { name: strings.userMenu.profile })
    expect(screen.queryByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: strings.voiceMove.disconnect })).toBeNull()
  })

  it("without the move permission: no Move to", async () => {
    const { user } = await openApp({ canMove: false }, true)
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await screen.findByRole("menuitem", { name: strings.userMenu.profile })
    expect(screen.queryByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) })).toBeNull()
  })
})

/*
  The mover's notice waits for the person to obey (A-014). The server echo only
  says the request left. A device that is catching up dropped the move, and the
  founder still read "You moved Ana to Estúdio".
*/
describe("the mover's notice", () => {
  async function moveAna(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    await user.pointer({ keys: "[MouseRight]", target: await within(memberList()).findByText("Ana") })
    await user.click(await screen.findByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) }))
    await user.click(await screen.findByRole("menuitem", { name: "Estúdio" }))
  }

  it('says "You moved" only when Ana announces herself in the destination room', async () => {
    const { user, moveVoice, anunciar } = await openApp({ canMove: true }, true)
    await moveAna(user)
    expect(moveVoice).toHaveBeenCalled()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(screen.queryByText(strings.voiceMove.sent("Ana", "Estúdio"))).toBeNull()
    await anunciar({ channel: CHANNEL, room: "estudio", from: ANA, joined: true })
    expect(await screen.findByText(strings.voiceMove.sent("Ana", "Estúdio"))).toBeTruthy()
  })

  it("says Ana did not move when no announcement comes in time", async () => {
    const { user, moveVoice } = await openApp({ canMove: true }, true)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await moveAna(user)
      expect(moveVoice).toHaveBeenCalled()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(MOVER_CONFIRMA_EM_MS + 100)
      })
      expect(screen.getByText(strings.voiceMove.notMoved("Ana"))).toBeTruthy()
      expect(screen.queryByText(strings.voiceMove.sent("Ana", "Estúdio"))).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("message author menu: Move to", () => {
  async function openAuthorMore(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    const row = (await screen.findByText("olá")).closest("article") as HTMLElement
    await user.click(within(row).getByTitle(strings.personProfile.openHint("Ana")))
    const more = await findMore()
    await user.click(more)
  }
  async function findMore(): Promise<HTMLElement> {
    return screen.findByRole("button", { name: strings.userMenu.more("Ana") })
  }

  it("the author's profile menu offers Move to when the author is in a voice room", async () => {
    const { user } = await openApp({ canMove: true }, true)
    await openAuthorMore(user)
    expect(await screen.findByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) })).toBeTruthy()
  })

  it("not in a voice room, or without permission: no Move to", async () => {
    const { user } = await openApp({ canMove: true }, false)
    await openAuthorMore(user)
    await screen.findAllByRole("menuitem")
    expect(screen.queryByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) })).toBeNull()
    cleanup()
    const without = await openApp({ canMove: false }, true)
    await openAuthorMore(without.user)
    await screen.findAllByRole("menuitem")
    expect(screen.queryByRole("menuitem", { name: new RegExp(strings.voiceMove.menu) })).toBeNull()
  })
})
