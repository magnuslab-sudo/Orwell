import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { EnclaveBridge } from "./bridge.js"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * "Take over the administration" is not offered in the common room (A-018).
 *
 * A newcomer joins the common room by the card and often has no founder record
 * until the founder's device is back. That is not a channel with no owner, and
 * the button let any member take the channel on their own device. In another
 * channel with no founder record the button stays; the session then asks the
 * server who claimed the channel.
 */

afterEach(cleanup)

const EU = "@eu:casa.pt"
const COMUM = "!praca:casa.pt"
const OUTRO = "!lagar:casa.pt"
const MURAL_EU = moradaDeTeste("mural eu", "casa.pt")

function ponte(canal: string, reclamou: ReturnType<typeof vi.fn>): EnclaveBridge {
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
      commonRoom: async () => COMUM,
    },
    channels: {
      list: async () => [canal],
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
      rooms: () => [],
      meta: () => null,
      setMeta: async () => ({ ok: true }),
      mayEdit: () => false,
      founder: () => null,
      admins: () => [],
      roles: () => [],
      rolesFor: () => [],
      setRoles: async () => ({ ok: true }),
      mayManageRoles: () => false,
      claimFounder: async (channel: string) => {
        reclamou(channel)
        return { ok: true }
      },
      nicknames: () => ({}),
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
      connection: (handler: (event: { state: string }) => void) => {
        setTimeout(() => handler({ state: "online" }), 0)
        return () => {}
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

async function abrirPropriedades(canal: string): Promise<void> {
  const user = userEvent.setup()
  render(<App bridge={ponte(canal, vi.fn())} />)
  await screen.findByRole("button", { name: strings.rail.chat })
  await user.click(screen.getByRole("button", { name: strings.rail.chat }))
  const linha = (await vi.waitFor(() => {
    const encontrada = document.querySelector(".channel-row")
    if (!encontrada) throw new Error("no channel row yet")
    return encontrada
  })) as HTMLElement
  await user.pointer({ keys: "[MouseRight]", target: linha })
  await user.click(await screen.findByText(strings.menu.properties))
  await screen.findByRole("heading", { name: strings.roomProperties.title })
}

describe("the claim button and the common room (A-018)", () => {
  it("is not offered in the common room, even with no founder record", async () => {
    await abrirPropriedades(COMUM)
    expect(screen.queryByRole("button", { name: strings.roomProperties.claim })).toBeNull()
  })

  it("is still offered in another channel with no founder record", async () => {
    await abrirPropriedades(OUTRO)
    expect(await screen.findByRole("button", { name: strings.roomProperties.claim })).toBeTruthy()
  })
})
