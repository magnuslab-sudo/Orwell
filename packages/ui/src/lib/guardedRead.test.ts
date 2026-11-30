import { beforeEach, describe, expect, it } from "vitest"
import type { EnclaveBridge } from "../bridge.js"
import { clearDiagnostics, diagnosticsSnapshot } from "./diagnostics.js"
import { guardChannelReads, guardedRead } from "./guardedRead.js"
import { reportLog } from "./reportLog.js"

/**
 * UX-6: on the web, every synchronous read of the core ran unguarded inside the
 * draw of `Shell`. One stored record of a shape the core did not expect threw a
 * native error into the outer boundary: Error 901, again after every reload.
 * The desktop app already gave the default value and one log line.
 */
beforeEach(clearDiagnostics)

function throwing(): never {
  throw new TypeError("Cannot read properties of null (reading 't')")
}

describe("guardedRead", () => {
  it("returns the value of a read that works", () => {
    expect(guardedRead("rooms", () => [1], [])).toEqual([1])
  })

  it("returns the default of a read that throws, and logs one line read-failed <name>", () => {
    expect(guardedRead("roles", throwing, [])).toEqual([])
    const lines = reportLog(diagnosticsSnapshot())
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain("read-failed roles TypeError")
    // No message text: the engine's sentence can hold a name.
    expect(lines[0]).not.toContain("Cannot read")
  })

  it("logs a read that keeps failing once, not once per draw", () => {
    for (let draw = 0; draw < 50; draw++) guardedRead("tickets", throwing, [])
    expect(diagnosticsSnapshot()).toHaveLength(1)
  })

  it("gives the default when the answer has the wrong shape", () => {
    expect(guardedRead("rooms", () => undefined as unknown as number[], [])).toEqual([])
    expect(guardedRead("mayPin", () => "yes" as unknown as boolean, false)).toBe(false)
    expect(guardedRead("nicknames", () => null as unknown as Record<string, string>, {})).toEqual({})
    expect(guardedRead("founder", () => "@a:b", null as string | null)).toBe("@a:b")
  })
})

describe("guardChannelReads", () => {
  it("guards every synchronous read and leaves the requests alone", async () => {
    const send = async (): Promise<{ ok: boolean }> => ({ ok: true })
    const channels = {
      rooms: throwing,
      roles: throwing,
      tickets: throwing,
      nicknames: throwing,
      pins: throwing,
      mayModerate: throwing,
      permissoes: {
        todos: throwing,
        em: throwing,
        mayManageRole: throwing,
        delegacao: throwing,
        sobreposicoes: throwing,
        maySetSobreposicoes: throwing,
        setSobreposicoes: send,
      },
      send,
    } as unknown as EnclaveBridge["channels"]
    const guarded = guardChannelReads(channels)
    expect(guarded.rooms("!c")).toEqual([])
    expect(guarded.roles("!c")).toEqual([])
    expect(guarded.tickets?.("!c", "r")).toEqual([])
    expect(guarded.nicknames?.("!c")).toEqual({})
    expect(guarded.pins?.("!c", "r")).toEqual([])
    expect(guarded.mayModerate?.("!c", "@a")).toBe(false)
    expect(guarded.permissoes?.em("!c", "@a")).toEqual([])
    expect(guarded.permissoes?.todos("!c")).toEqual({ powers: [], definido: false })
    expect(guarded.send).toBe(send)
    expect(guarded.permissoes?.setSobreposicoes).toBe(send)
    // An absent read stays absent: the screen reads its absence as "old host".
    expect(guarded.closedRooms).toBeUndefined()
    expect(reportLog(diagnosticsSnapshot()).join("\n")).toContain("read-failed permissoes.em TypeError")
  })
})
