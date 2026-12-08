import { describe, expect, it } from "vitest"
import { soDasVotacoes } from "./App.js"
import type { ChatMessage } from "./types.js"

/**
 * What the polls room keeps of a vault or archive read (diag-votacao), now with the
 * comment threads (12/2026): the polls, their comments and replies at any depth, and the
 * edits and tombstones that point at any of them. Everything else stays out.
 */

const C = "!c:casa.pt"
let seq = 0
const m = (payload: Record<string, unknown>, sender = "@ana:casa.pt"): ChatMessage =>
  ({ channel: C, seq: seq++, sender, payload: { t: "message", sentAt: 1, ...payload } }) as ChatMessage

describe("soDasVotacoes com comentários", () => {
  it("guarda a votação, o comentário, a resposta à resposta e as lápides e edições deles", () => {
    const todas = [
      m({ id: "v1", room: "votos", body: "P?", poll: { question: "P?", options: ["a", "b"] } }),
      m({ id: "c1", room: "votos", body: "um", replyTo: "v1" }),
      m({ id: "r1", room: "votos", body: "dois", replyTo: "c1" }),
      m({ id: "r2", room: "votos", body: "três", replyTo: "r1" }),
      m({ t: "redact", id: "x1", target: "r1" }),
      m({ t: "edit", id: "e1", target: "c1", body: "um!" }),
      m({ id: "solta", room: "votos", body: "conversa" }),
      m({ id: "outra", room: "geral", body: "resposta a outra coisa", replyTo: "solta" }),
      m({ t: "redact", id: "x2", target: "solta" }),
    ]
    const ids = soDasVotacoes(todas).map((message) => message.payload.id)
    expect(ids).toEqual(["v1", "c1", "r1", "r2", "x1", "e1"])
  })
})
