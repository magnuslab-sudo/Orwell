import { describe, expect, it } from "vitest"
import { nicknameSentence, successionSentence } from "./permissoes.js"
import { SALA_DA_PERGUNTA } from "./payload.js"
import {
  ROOM_KINDS_SPLIT_SINCE_MINUTE,
  roomAccepts,
  roomKindOf,
  roomKindRuleApplies,
  roomKindToKeep,
  roomUseOf,
} from "./roomKind.js"

/**
 * Voice rooms are voice only, text rooms text only (1.4.0, decision 3): the pure
 * rule that the sender and every receiver share.
 */

const message = (room?: string) => ({ t: "message", id: "m1", sentAt: 1, body: "hi", ...(room !== undefined ? { room } : {}) })

describe("roomUseOf: what each payload needs", () => {
  it("a message, a post and a typing line need a text room; absent is the default room", () => {
    expect(roomUseOf(message("sala"))).toEqual({ kind: "text", room: "sala" })
    expect(roomUseOf(message())).toEqual({ kind: "text", room: "" })
    expect(roomUseOf({ t: "post", room: "mural" })).toEqual({ kind: "text", room: "mural" })
    expect(roomUseOf({ t: "typing", room: "sala", until: 5 })).toEqual({ kind: "text", room: "sala" })
  })

  it("call signalling bound to a room needs a voice room", () => {
    for (const t of ["voice.join", "voice.offer", "voice.answer", "voice.ice", "voice.move"]) {
      expect(roomUseOf({ t, room: "voz" })).toEqual({ kind: "voice", room: "voz" })
    }
    expect(roomUseOf({ t: "voice.join" })).toEqual({ kind: "voice", room: "" })
  })

  it("leave, key, edits, reactions, deletions, system acts and the presence question are not judged", () => {
    expect(roomUseOf({ t: "voice.leave", room: "texto" })).toBeNull()
    expect(roomUseOf({ t: "voice.key", keyId: 1, rotatedAt: 1 })).toBeNull()
    expect(roomUseOf({ t: "edit", id: "e", target: "m1", editedAt: 1, body: "x" })).toBeNull()
    expect(roomUseOf({ t: "reaction", target: "m1", emoji: "👍", remove: false })).toBeNull()
    expect(roomUseOf({ t: "redact", id: "r", target: "m1", redactedAt: 1 })).toBeNull()
    expect(roomUseOf({ ...message("voz"), body: nicknameSentence("A", null), apelido: { subject: "@a:x", nick: "A", at: 1 } })).toBeNull()
    expect(roomUseOf({ ...message("voz"), body: successionSentence("@a:x"), sucessora: { para: "@a:x", at: 1 } })).toBeNull()
    expect(roomUseOf({ t: "voice.join", room: SALA_DA_PERGUNTA })).toBeNull()
    expect(roomUseOf({ t: "voice.move", subject: "@a:x", room: SALA_DA_PERGUNTA, desligar: true, at: 1 })).toBeNull()
    expect(roomUseOf({ t: "channel.meta", room: "voz", kind: "text" })).toBeNull()
  })
})

describe("roomAccepts", () => {
  it("text in a voice room and a call in a text room are refused; the right kind passes", () => {
    expect(roomAccepts("voice", message("voz"))).toBe(false)
    expect(roomAccepts("text", { t: "voice.join", room: "texto" })).toBe(false)
    expect(roomAccepts("text", message("texto"))).toBe(true)
    expect(roomAccepts("voice", { t: "voice.offer", room: "voz" })).toBe(true)
  })

  it("a room not known yet holds: nothing is dropped on a guess", () => {
    expect(roomAccepts(undefined, message("voz"))).toBe(true)
    expect(roomAccepts(undefined, { t: "voice.join", room: "texto" })).toBe(true)
  })
})

describe("the cut minute", () => {
  it("is a whole UTC minute, not before 1.3.40 was built (1/12/2026)", () => {
    expect(Number.isInteger(ROOM_KINDS_SPLIT_SINCE_MINUTE)).toBe(true)
    expect(ROOM_KINDS_SPLIT_SINCE_MINUTE * 60_000).toBeGreaterThanOrEqual(Date.UTC(2026, 11, 1))
  })

  it("an event the server received before the cut keeps its old reading; from the cut on it is judged", () => {
    const corte = 1_000
    expect(roomKindRuleApplies(corte - 1, 0, corte)).toBe(false)
    expect(roomKindRuleApplies(corte, 0, corte)).toBe(true)
    expect(roomKindRuleApplies(corte + 60, 0, corte)).toBe(true)
  })

  it("an event with no server minute is judged by this device's clock", () => {
    const corte = 1_000
    expect(roomKindRuleApplies(undefined, (corte - 1) * 60_000, corte)).toBe(false)
    expect(roomKindRuleApplies(undefined, corte * 60_000, corte)).toBe(true)
  })
})

describe("the kind is changed only by someone who may manage rooms", () => {
  const voz = { t: "channel.meta", room: "voz", name: "voz", kind: "voice" }
  const forjada = { ...voz, kind: "text", name: "voz renomeada" }

  it("a statement without authority keeps the stored kind", () => {
    expect(roomKindToKeep(voz, forjada, false)).toBe("voice")
  })

  it("a statement with authority changes it", () => {
    expect(roomKindToKeep(voz, forjada, true)).toBe("text")
  })

  it("a room with nothing stored takes the kind it is declared with", () => {
    expect(roomKindToKeep(undefined, voz, false)).toBe("voice")
  })

  it("absent or unknown kind reads as text, the schema default", () => {
    expect(roomKindOf({ t: "channel.meta" })).toBe("text")
    expect(roomKindOf({ kind: "stage" })).toBe("text")
    expect(roomKindOf(undefined)).toBe("text")
  })
})
