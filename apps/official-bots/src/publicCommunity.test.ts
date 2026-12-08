import type { Session } from "@enclave/client-core"
import { OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED } from "@enclave/protocol"
import { describe, expect, it, vi } from "vitest"
import { outletFromSession } from "./session.js"

/** A bot posts only in MLS communities: the public Orwell community has no bots (1.4.8). */
describe("the public Orwell community", () => {
  it("the outlet refuses a post there, and sends nothing", async () => {
    const send = vi.fn(async () => {})
    const session = { connection: "online", commonRoom: "!orwell:example.org", send, on: () => () => {} } as unknown as Session
    const outlet = outletFromSession(session)
    await expect(outlet.publicar({ channel: "!orwell:example.org", text: "hello" })).rejects.toThrow(OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED)
    expect(send).not.toHaveBeenCalled()
    await outlet.publicar({ channel: "!team:example.org", text: "hello" })
    expect(send).toHaveBeenCalledTimes(1)
  })
})
