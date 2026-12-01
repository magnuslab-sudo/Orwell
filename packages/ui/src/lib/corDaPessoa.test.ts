import { describe, expect, it } from "vitest"
import { CORES_DAS_PESSOAS, corDaPessoa, estiloDaPessoa } from "./corDaPessoa.js"

describe("corDaPessoa", () => {
  it("é a mesma para o mesmo endereço, sempre, e ignora maiúsculas e espaços à volta", () => {
    expect(corDaPessoa("@ana")).toBe(corDaPessoa("@ana"))
    expect(corDaPessoa("@Ana")).toBe(corDaPessoa("@ana"))
    expect(corDaPessoa(" @ana ")).toBe(corDaPessoa("@ana"))
  })

  it("fica sempre dentro da paleta", () => {
    for (let i = 0; i < 2000; i++) {
      const cor = corDaPessoa(`@pessoa${i}:servidor.exemplo`)
      expect(Number.isInteger(cor)).toBe(true)
      expect(cor).toBeGreaterThanOrEqual(0)
      expect(cor).toBeLessThan(CORES_DAS_PESSOAS)
    }
  })

  it("espalha as pessoas por todas as cores, sem uma que leve quase toda a gente", () => {
    const contas = new Array<number>(CORES_DAS_PESSOAS).fill(0)
    const total = 11_000
    for (let i = 0; i < total; i++) contas[corDaPessoa(`@p${i}`)] = (contas[corDaPessoa(`@p${i}`)] ?? 0) + 1
    const media = total / CORES_DAS_PESSOAS
    for (const n of contas) {
      expect(n).toBeGreaterThan(media * 0.8)
      expect(n).toBeLessThan(media * 1.2)
    }
  })

  it("endereços que só diferem numa letra caem, em geral, em cores diferentes", () => {
    const vizinhos = ["@ana", "@anb", "@anc", "@and", "@ane", "@anf"].map(corDaPessoa)
    expect(new Set(vizinhos).size).toBeGreaterThanOrEqual(4)
  })
})

describe("estiloDaPessoa", () => {
  it("dá o fundo e a tinta da cor da pessoa", () => {
    expect(estiloDaPessoa("@ana")).toEqual({
      background: `var(--pessoa-${corDaPessoa("@ana")})`,
      color: "var(--tinta-da-pessoa)",
    })
  })

  it("sem endereço não dá nada, e fica a cor da folha", () => {
    expect(estiloDaPessoa(undefined)).toBeUndefined()
    expect(estiloDaPessoa("")).toBeUndefined()
  })
})
