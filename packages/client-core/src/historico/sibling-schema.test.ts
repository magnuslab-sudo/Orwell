import { describe, expect, it } from "vitest"
import type { StoredChatMessage } from "../vault.js"
import { entradaDoIrmaoNoEsquema } from "./conteudo.js"

/**
 * UI-2: history from a sibling device entered the vault without the payload
 * schema, and the screen trusted it. Now a field of the wrong kind drops the
 * entry; what is absent, outside today's limits, or of an unknown type stays.
 */
function entry(payload: Record<string, unknown>): StoredChatMessage {
  return { seq: 1, sender: "@a:x", at: 1_000, payload: payload as StoredChatMessage["payload"] }
}

const MESSAGE = { t: "message", id: "mensagem-1", sentAt: 1_000, body: "olá", attachments: [], mentions: [] }

describe("a sibling's entry against the payload schema (UI-2)", () => {
  it("keeps a healthy message", () => {
    expect(entradaDoIrmaoNoEsquema(entry(MESSAGE))).toBe(true)
  })

  it("drops a message whose mentions is a text", () => {
    expect(entradaDoIrmaoNoEsquema(entry({ ...MESSAGE, mentions: "x" }))).toBe(false)
  })

  it("drops a message whose body is a number", () => {
    expect(entradaDoIrmaoNoEsquema(entry({ ...MESSAGE, body: 5 }))).toBe(false)
  })

  it("keeps a message without attachments: the screen fills the list in", () => {
    const { attachments: _none, ...sem } = MESSAGE
    expect(entradaDoIrmaoNoEsquema(entry(sem))).toBe(true)
  })

  it("keeps an entry of an older version, outside today's limits", () => {
    expect(entradaDoIrmaoNoEsquema(entry({ ...MESSAGE, id: "m1" }))).toBe(true)
  })

  it("keeps a type this version does not know, as a newer sibling sends it", () => {
    expect(entradaDoIrmaoNoEsquema(entry({ t: "something.new", value: 5 }))).toBe(true)
  })

  it("keeps an image whose bytes were evicted", () => {
    const evicted = { name: "a.png", mediaType: "image/png", byteLength: 10, evicted: true }
    expect(entradaDoIrmaoNoEsquema(entry({ ...MESSAGE, attachments: [evicted] }))).toBe(true)
  })
})
