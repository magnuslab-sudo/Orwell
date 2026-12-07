import { describe, expect, it } from "vitest"
import { banEntryWins } from "./banOrder.js"

/**
 * The public room's ban list follows the server's order (`seq`), not the
 * author's clock (1.4.7, U4). A ban stamped an hour ahead (the server allows
 * that much clock drift) no longer outranks the lifting that came after it.
 * MLS channels have no server order for a ban, and keep the newest stamp.
 */
describe("ban list order (1.4.7, U4)", () => {
  const agora = 1_800_000_000_000

  it("public room: the higher seq wins, whatever the author's clock says", () => {
    const ban = { banned: true, at: agora + 60 * 60_000, por: "@mod:t", seq: 31 }
    expect(banEntryWins(ban, { at: agora, seq: 32 })).toBe(true)
    expect(banEntryWins({ ...ban, seq: 32 }, { at: agora + 2 * 60 * 60_000, seq: 31 })).toBe(false)
    expect(banEntryWins({ ...ban, seq: 32 }, { at: agora, seq: 32 })).toBe(false)
  })

  it("an entry kept before 1.4.7 (no seq) gives way to one the server ordered", () => {
    expect(banEntryWins({ banned: true, at: agora + 60 * 60_000, por: "@mod:t" }, { at: agora, seq: 5 })).toBe(true)
  })

  it("MLS channel (no seq): the newest stamp wins, as before", () => {
    const ban = { banned: true, at: agora, por: "@mod:t" }
    expect(banEntryWins(undefined, { at: 1 })).toBe(true)
    expect(banEntryWins(ban, { at: agora + 1 })).toBe(true)
    expect(banEntryWins(ban, { at: agora })).toBe(false)
  })
})
