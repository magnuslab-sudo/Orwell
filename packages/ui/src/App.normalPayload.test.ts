import { describe, expect, it } from "vitest"
import { normalPayload } from "./App.js"

/** UI-2, layer 2: no screen ever sees a payload field of an impossible kind. */
describe("normalPayload", () => {
  it("returns a healthy payload as it is", () => {
    const healthy = { t: "message", id: "mensagem-1", body: "olá", sentAt: 5, attachments: [], mentions: ["@a:b"] }
    expect(normalPayload(healthy)).toBe(healthy)
  })

  it("puts every field of the wrong kind in its empty form", () => {
    expect(
      normalPayload({
        t: "message",
        body: 5,
        id: 7,
        sentAt: Number.NaN,
        mentions: "x",
        attachments: [null, { name: "a" }],
        tags: [1, "a"],
        poll: { question: "?", options: "a,b" },
        invite: "x",
      }),
    ).toEqual({ t: "message", body: "", mentions: [], attachments: [{ name: "a" }], tags: ["a"] })
  })

  it("gives a payload of no type for anything that is not an object", () => {
    for (const raw of [null, undefined, 5, "message", []]) expect(normalPayload(raw)).toEqual({ t: "" })
    expect(normalPayload({ t: 3, body: "x" })).toEqual({ t: "", body: "x" })
  })
})
