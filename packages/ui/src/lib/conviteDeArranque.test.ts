import { describe, expect, it } from "vitest"
import { moradaDeSala, parseServerName } from "@enclave/protocol"
import { canalAEsperaParaMostrar, nomeDaComunidadeParaMostrar, nomeDoSelo } from "./conviteDeArranque.js"
import { en } from "../linguas/en.js"
import { pt } from "../linguas/pt.js"

/**
 * The name of a pending channel (bugs A and B from the 1.0 live test): an opaque
 * address never goes to the screen, and addresses with names stay as they were.
 */
describe("canalAEsperaParaMostrar", () => {
  const OPACA = moradaDeSala(parseServerName("casa.pt"))

  it("uma morada opaca: o nome do selo, depois o publicado, e sem nenhum, nada", () => {
    expect(canalAEsperaParaMostrar(OPACA, "Clube", "Outro")).toBe("Clube")
    expect(canalAEsperaParaMostrar(OPACA, null, "Publicado")).toBe("Publicado")
    expect(canalAEsperaParaMostrar(OPACA, null, undefined)).toBeNull()
    expect(canalAEsperaParaMostrar(OPACA, null, "")).toBeNull()
  })

  it("o nome publicado também é limpo: sem marcas de direcção", () => {
    expect(canalAEsperaParaMostrar(OPACA, null, "\u202Elareg")).toBe("lareg")
  })

  it("uma morada com nome (de antes da 1.0) diz o nome dela, como antes", () => {
    expect(canalAEsperaParaMostrar("!sala-nova:casa.pt", null, undefined)).toBe("sala-nova")
    expect(canalAEsperaParaMostrar("!sala-nova:casa.pt", "Clube", "Publicado")).toBe("sala-nova")
  })

  it("o nome do selo sai limpo, e um selo vazio não é nome", () => {
    expect(nomeDoSelo({ canal: "\u202EClube" })).toBe("Clube")
    expect(nomeDoSelo({ canal: "" })).toBeNull()
    expect(nomeDoSelo(null)).toBeNull()
  })
})

/** The community name in the list and the header (1.4.7): never the opaque address. */
describe("nomeDaComunidadeParaMostrar", () => {
  const OPACA = moradaDeSala(parseServerName("casa.pt"))

  it("o nome publicado ganha a tudo", () => {
    expect(nomeDaComunidadeParaMostrar(OPACA, "Clube", "Do convite")).toBe("Clube")
  })

  it("uma morada opaca sem nome publicado: o nome do convite, limpo; sem ele, nada (nunca a morada)", () => {
    expect(nomeDaComunidadeParaMostrar(OPACA, undefined, "Clube\u202e")).toBe("Clube")
    expect(nomeDaComunidadeParaMostrar(OPACA, undefined, undefined)).toBeNull()
    expect(nomeDaComunidadeParaMostrar(OPACA, "", "")).toBeNull()
  })

  it("uma morada com nome (antes da 1.0) diz o seu nome, como sempre", () => {
    expect(nomeDaComunidadeParaMostrar("!geral:orwell.pt", undefined, undefined)).toBe("geral")
  })

  it("o texto de espera, nas duas línguas", () => {
    expect(en.sidebar?.nomeDaComunidadeACarregar).toBe("Loading the community name…")
    expect(pt.sidebar.nomeDaComunidadeACarregar).toBe("A carregar o nome da comunidade…")
  })
})
