import { describe, expect, it } from "vitest"
import { corpoDaAberturaDoTicket, lerCorpoDaAberturaDoTicket } from "./actosEmTexto.js"

describe("the body of a ticket opening", () => {
  it("is written in English, the default language", () => {
    expect(corpoDaAberturaDoTicket("Login fails")).toBe("Opened a ticket: Login fails")
  })

  it("reads back the subject of a body this core wrote", () => {
    expect(lerCorpoDaAberturaDoTicket("Opened a ticket: Login fails")).toBe("Login fails")
  })

  it("also reads the Portuguese body of versions up to 1.3.29", () => {
    expect(lerCorpoDaAberturaDoTicket("Abriu um ticket: Não entra")).toBe("Não entra")
  })

  it("reads nothing from any other body", () => {
    expect(lerCorpoDaAberturaDoTicket("I opened a ticket")).toBeUndefined()
    expect(lerCorpoDaAberturaDoTicket("Opened a ticket: ")).toBeUndefined()
  })
})
