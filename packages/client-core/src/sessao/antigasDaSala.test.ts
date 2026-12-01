import { describe, expect, it } from "vitest"
import type { VaultContents } from "../vault.js"
import { antigasNaSala } from "./antigasDaSala.js"

const msg = (seq: number, room?: string) => ({ seq, sender: "@a:s", at: 1, payload: { t: "message", id: `m${seq}`, body: "x", ...(room ? { room } : {}) } })
const C = "!c:s"
const contents = (history: unknown[], extra: Partial<VaultContents> = {}): VaultContents => ({ history: { [C]: history }, ...extra }) as unknown as VaultContents

describe("older messages of one room (1.3.42)", () => {
  it("the vault holds lines of the room: yes; of other rooms only: no", () => {
    expect(antigasNaSala({ contents: contents([msg(3, "lagar"), msg(9)]), canal: C, sala: "lagar", lugar: null, membrosTem: false })).toBe(true)
    expect(antigasNaSala({ contents: contents([msg(9, "eira")]), canal: C, sala: "lagar", lugar: null, membrosTem: false })).toBe(false)
  })

  it("archived pages count (they do not say their rooms)", () => {
    const arquivo = { [C]: [{ sha: "s", n: 100, de: 1, ate: 2, media: [] }] } as unknown as VaultContents["arquivoDaConversa"]
    expect(antigasNaSala({ contents: contents([], { arquivoDaConversa: arquivo }), canal: C, sala: "lagar", lugar: null, membrosTem: false })).toBe(true)
  })

  it("the members' past counts for a room that existed before the seat, not for one made after it", () => {
    const channelRooms = { [C]: { velha: { seq: 5, at: 1 }, nova: { seq: 50, at: 2 } } } as unknown as VaultContents["channelRooms"]
    const base = { contents: contents([], { channelRooms }), canal: C, lugar: 20, membrosTem: true }
    expect(antigasNaSala({ ...base, sala: "velha" })).toBe(true)
    expect(antigasNaSala({ ...base, sala: "nova" })).toBe(false)
    expect(antigasNaSala({ ...base, sala: "" })).toBe(true)
    expect(antigasNaSala({ ...base, sala: "velha", membrosTem: false })).toBe(false)
  })
})
