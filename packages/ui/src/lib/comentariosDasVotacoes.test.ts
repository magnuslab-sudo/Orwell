import { describe, expect, it } from "vitest"
import type { ChatMessage } from "../types.js"
import { comentariosDasVotacoes } from "./comentariosDasVotacoes.js"

/**
 * The comment thread under each poll (12/2026). A comment is a plain message of the
 * polls room that replies to the poll (`replyTo`); a reply to a comment threads under
 * that comment. Deleted by the author: gone. Deleted by moderation: a placeholder.
 */

const CANAL = "!canal:casa.pt"
const ANA = "@ana:casa.pt"
const BRUNO = "@bruno:casa.pt"
const CARLA = "@carla:casa.pt"

let seq = 0
const msg = (sender: string, payload: ChatMessage["payload"]): ChatMessage => ({ channel: CANAL, seq: seq++, sender, payload })

const votacao = (id: string, room = "votos") =>
  msg(ANA, { t: "message", id, sentAt: 1, body: "Jantar?", room, poll: { question: "Jantar?", options: ["Sim", "Não"] } } as ChatMessage["payload"])
const comentario = (sender: string, id: string, replyTo: string, sentAt: number, room = "votos", body = id) =>
  msg(sender, { t: "message", id, sentAt, body, room, replyTo } as ChatMessage["payload"])
const apagar = (sender: string, target: string) => msg(sender, { t: "redact", id: `r-${target}`, target } as ChatMessage["payload"])

const modera = (quem: string): boolean => quem === ANA

describe("comentariosDasVotacoes", () => {
  it("groups comments under their poll, replies under their comment, oldest first, and counts them", () => {
    const mensagens = [
      votacao("v1"),
      votacao("v2"),
      comentario(BRUNO, "c2", "v1", 20),
      comentario(CARLA, "c1", "v1", 10),
      comentario(CARLA, "r1", "c2", 30),
      comentario(ANA, "r2", "r1", 40),
      comentario(BRUNO, "c3", "v2", 50),
    ]
    const fios = comentariosDasVotacoes(mensagens, CANAL, modera)
    const v1 = fios.get("v1")
    expect(v1?.total).toBe(4)
    expect(v1?.comentarios.map((c) => c.id)).toEqual(["c1", "c2"])
    // A reply to a reply stays under the same top comment, one level deep.
    expect(v1?.comentarios[1]?.respostas.map((r) => r.id)).toEqual(["r1", "r2"])
    expect(v1?.comentarios[1]?.respostas[1]?.respondeA).toBe("r1")
    expect(fios.get("v2")?.total).toBe(1)
  })

  it("a plain message in the polls room, or a reply to something that is not a poll's thread, is not a comment", () => {
    const fios = comentariosDasVotacoes(
      [votacao("v1"), msg(BRUNO, { t: "message", id: "solta", sentAt: 5, body: "olá", room: "votos" } as ChatMessage["payload"]), comentario(BRUNO, "x", "nada", 6)],
      CANAL,
      modera,
    )
    expect(fios.get("v1")?.total ?? 0).toBe(0)
  })

  it("a comment from another room does not join the poll's thread", () => {
    const fios = comentariosDasVotacoes([votacao("v1"), comentario(BRUNO, "c1", "v1", 10, "geral")], CANAL, modera)
    expect(fios.get("v1")?.total ?? 0).toBe(0)
  })

  it("deleted by its author: gone, and its replies stay under a placeholder", () => {
    const fios = comentariosDasVotacoes(
      [votacao("v1"), comentario(BRUNO, "c1", "v1", 10), comentario(CARLA, "r1", "c1", 20), apagar(BRUNO, "c1")],
      CANAL,
      modera,
    )
    const v1 = fios.get("v1")
    expect(v1?.total).toBe(1)
    expect(v1?.comentarios[0]).toMatchObject({ id: "c1", apagado: "autor" })
    expect(v1?.comentarios[0]?.respostas.map((r) => r.id)).toEqual(["r1"])
  })

  it("deleted by a moderator: a placeholder without the text, not counted", () => {
    const fios = comentariosDasVotacoes([votacao("v1"), comentario(BRUNO, "c1", "v1", 10, "votos", "segredo"), apagar(ANA, "c1")], CANAL, modera)
    const v1 = fios.get("v1")
    expect(v1?.total).toBe(0)
    expect(v1?.comentarios[0]).toMatchObject({ id: "c1", apagado: "moderacao" })
    expect(v1?.comentarios[0]?.message.payload.body ?? "").not.toContain("segredo")
  })

  it("someone without the power deleting another person's comment changes nothing", () => {
    const fios = comentariosDasVotacoes([votacao("v1"), comentario(BRUNO, "c1", "v1", 10), apagar(CARLA, "c1")], CANAL, modera)
    expect(fios.get("v1")?.total).toBe(1)
    expect(fios.get("v1")?.comentarios[0]?.apagado).toBeNull()
  })

  it("a reply cycle (altered client) ends without hanging", () => {
    const fios = comentariosDasVotacoes([votacao("v1"), comentario(BRUNO, "a", "b", 10), comentario(CARLA, "b", "a", 11)], CANAL, modera)
    expect(fios.get("v1")?.total ?? 0).toBe(0)
  })
})
