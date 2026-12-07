import { describe, expect, it } from "vitest"
import type { VaultContents } from "../vault.js"
import { loadOlderResultOf, oldestHeldLine } from "./publicRoomOlder.js"

describe("public room: what a page back tells the interface (1.4.7, U2)", () => {
  it("lines or more left: loaded; nothing and nothing older: end; a page that did not come: failed", () => {
    expect(loadOlderResultOf({ applied: 60, more: false, failed: false })).toEqual({ outcome: "loaded", lines: 60 })
    expect(loadOlderResultOf({ applied: 0, more: true, failed: false })).toEqual({ outcome: "loaded", lines: 0 })
    expect(loadOlderResultOf({ applied: 0, more: false, failed: false })).toEqual({ outcome: "end", lines: 0 })
    expect(loadOlderResultOf({ applied: 0, more: true, failed: true })).toEqual({ outcome: "failed", lines: 0 })
  })

  it("the oldest line held: conversation only, not state, not inherited, not unsent; what waits for the archive counts", () => {
    const linha = (seq: number, t = "message", extra: Record<string, unknown> = {}) => ({ seq, sender: "@ana:casa.pt", at: seq, payload: { t }, ...extra })
    const contents = {
      history: { "!orwell:casa.pt": [linha(-1), linha(80, "message", { herdado: true }), linha(120), linha(130, "reaction")] },
      estadoDoCanal: { "!orwell:casa.pt": [linha(3, "role.define")] },
      porArquivar: { "!orwell:casa.pt": [linha(95)] },
    } as unknown as VaultContents
    expect(oldestHeldLine(contents, "!orwell:casa.pt")).toBe(95)
    expect(oldestHeldLine(contents, "!outro:casa.pt")).toBeUndefined()
  })
})
