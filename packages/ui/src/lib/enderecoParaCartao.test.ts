import { describe, expect, it } from "vitest"
import { enderecoParaCartao } from "./enderecoParaCartao.js"

/**
 * The address of a text that gets a link card (1.4.17).
 *
 * A card is fetched while the person writes, and it shows the title and the
 * picture to everybody. So an address the person hid (a spoiler), wrote as
 * code, or gave to a command is not for a card; and a word with no dot after
 * the scheme is not an address yet.
 */
describe("enderecoParaCartao", () => {
  it("the first address of plain text", () => {
    expect(enderecoParaCartao("vê https://exemplo.pt/a e https://outro.pt")).toBe("https://exemplo.pt/a")
    expect(enderecoParaCartao("www.exemplo.pt.")).toBe("https://www.exemplo.pt")
    expect(enderecoParaCartao("sem nada")).toBeNull()
  })

  it("not inside a spoiler, and not inside code", () => {
    expect(enderecoParaCartao("||https://exemplo.pt/segredo||")).toBeNull()
    expect(enderecoParaCartao("o fim: ||vê https://exemplo.pt/segredo|| pronto")).toBeNull()
    expect(enderecoParaCartao("`https://exemplo.pt/codigo`")).toBeNull()
    expect(enderecoParaCartao("```\ncurl https://exemplo.pt/api\n```")).toBeNull()
  })

  it("an address outside them still counts, also when formatted", () => {
    expect(enderecoParaCartao("||https://exemplo.pt/segredo|| e https://exemplo.pt/aberto")).toBe("https://exemplo.pt/aberto")
    expect(enderecoParaCartao("**vê** ~~isto~~ https://exemplo.pt/forte")).toBe("https://exemplo.pt/forte")
  })

  it("not in a command", () => {
    expect(enderecoParaCartao("/topic https://exemplo.pt", true)).toBeNull()
    expect(enderecoParaCartao("https://exemplo.pt", false)).toBe("https://exemplo.pt")
  })

  it("a host with no dot is not an address yet", () => {
    expect(enderecoParaCartao("https://a")).toBeNull()
    expect(enderecoParaCartao("https://intra/pagina")).toBeNull()
    expect(enderecoParaCartao("https://intra/pagina.html")).toBeNull()
    expect(enderecoParaCartao("http://localhost:3000")).toBeNull()
    expect(enderecoParaCartao("https://a.pt")).toBe("https://a.pt")
  })
})
