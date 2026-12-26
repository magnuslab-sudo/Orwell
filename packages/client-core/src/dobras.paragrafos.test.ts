import { describe, expect, it } from "vitest"
import { Payload } from "@enclave/protocol"
import { dobrarConversa, type EntradaDeDobra } from "./dobras.js"

/**
 * An edit keeps the paragraphs of its text on the way through (26/12/2026).
 *
 * Editing a message lost its line breaks, and the cause was the edit field of
 * the interface (an `<input>`, see `EditarMensagem`). This proves the rest of
 * the path never was: the protocol takes an edit body with "\n", and the fold
 * gives the line the body exactly as the author wrote it, for every device and
 * every member that reads it.
 */
const ANA = "@ana:x"
const CANAL = "!canal:x"
const PARAGRAFOS = "**Ordem do dia**\n\nprimeiro ponto\nsegundo ponto\n\n> citação"

type E = EntradaDeDobra & { payload: { t: string } & Record<string, unknown> }
const e = (seq: number, payload: { t: string } & Record<string, unknown>): E => ({
  seq,
  sender: ANA,
  channel: CANAL,
  payload,
})

describe("an edit keeps its paragraphs", () => {
  it("the protocol takes the edit body with its line breaks unchanged", () => {
    const edicao = { t: "edit", id: "edicao-0001", target: "mensagem-0001", editedAt: 1_767_000_000_000, body: PARAGRAFOS }
    const lida = Payload.parse(edicao) as { body: string }
    expect(lida.body).toBe(PARAGRAFOS)
  })

  it("the fold gives the line the edited body exactly, line breaks included", () => {
    const lista = [
      e(1, { t: "message", id: "mensagem-0001", sentAt: 1, body: "uma linha só" }),
      e(2, { t: "edit", id: "edicao-0001", target: "mensagem-0001", editedAt: 2, body: PARAGRAFOS }),
    ]
    const dita = dobrarConversa(lista)[0]
    expect(dita?.payload["body"]).toBe(PARAGRAFOS)
    expect(dita?.payload["editedAt"]).toBe(2)
  })
})
