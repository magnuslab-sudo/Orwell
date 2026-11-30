import { describe, expect, it } from "vitest"
import { definirLingua } from "../strings.js"
import { corpoParaMostrar } from "./corpoParaMostrar.js"

const aberto = { id: "t1", subject: "Login fails", state: "open", at: 1 }

describe("a ticket opening is said in the language of who reads", () => {
  it("English reader, Portuguese body of 1.3.29", () => {
    definirLingua("en")
    expect(corpoParaMostrar({ body: "Abriu um ticket: Login fails", ticket: aberto })).toBe("Opened a ticket: Login fails")
  })

  it("Portuguese reader, English body", () => {
    definirLingua("pt")
    expect(corpoParaMostrar({ body: "Opened a ticket: Login fails", ticket: aberto })).toBe("Abriu um ticket: Login fails")
    definirLingua("en")
  })

  it("a reopen is still a reopen", () => {
    definirLingua("en")
    expect(corpoParaMostrar({ body: 'Reopened the ticket "Login fails".', ticket: aberto })).toBe('Reopened the ticket "Login fails".')
  })
})
