import { describe, expect, it } from "vitest"
import { caixaDoItem, disporFilas, encaixar, RACIO_MAX, RACIO_MIN } from "./filasJustificadas.js"

/** A small deterministic random source, so a failure can be replayed. */
function aleatorio(semente: number): () => number {
  let s = semente >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const RACIOS = [9 / 16, 4 / 5, 1, 3 / 2, 16 / 9, 3, 4, 1 / 4, 2 / 3, 21 / 9]

describe("filasJustificadas: rows that fit the width, items in their own ratio", () => {
  it("every full row fills the width exactly, and every item keeps its box ratio", () => {
    const itens = RACIOS.map((racio, i) => ({ id: `m${i}`, racio }))
    const filas = disporFilas(itens, 1000, 220, 8)
    for (const fila of filas.slice(0, -1)) {
      const soma = fila.itens.reduce((n, item) => n + item.largura, 0) + 8 * (fila.itens.length - 1)
      expect(Math.abs(soma - 1000)).toBeLessThan(0.01)
    }
    for (const item of filas.flatMap((fila) => fila.itens)) {
      expect(item.largura / item.altura).toBeCloseTo(caixaDoItem(item.racio), 6)
    }
  })

  it("keeps the order: reading order is the feed order", () => {
    const itens = RACIOS.map((racio, i) => ({ id: `m${i}`, racio }))
    expect(disporFilas(itens, 900, 200, 4).flatMap((fila) => fila.itens.map((item) => item.id))).toEqual(itens.map((item) => item.id))
  })

  it("the last row is never stretched above the target height", () => {
    const filas = disporFilas([{ id: "a", racio: 1 }], 1000, 220, 8)
    expect(filas[0]?.itens[0]?.altura).toBe(220)
    expect(filas[0]?.incompleta).toBe(true)
  })

  it("a very tall or very wide item gets a bounded box; the picture inside keeps its own ratio (letterbox, never crop)", () => {
    expect(caixaDoItem(1 / 6)).toBe(RACIO_MIN)
    expect(caixaDoItem(8)).toBe(RACIO_MAX)
    const desenho = encaixar(1 / 6, 100 * RACIO_MIN, 100)
    expect(desenho.largura / desenho.altura).toBeCloseTo(1 / 6, 6)
    expect(desenho.altura).toBeLessThanOrEqual(100)
  })

  it("property: over random mixes and widths, no picture is ever drawn in another ratio", () => {
    const sorte = aleatorio(20261208)
    for (let volta = 0; volta < 300; volta++) {
      const n = 1 + Math.floor(sorte() * 24)
      const itens = Array.from({ length: n }, (_, i) => ({ id: `x${i}`, racio: 0.1 + sorte() * 6 }))
      const largura = 300 + sorte() * 1500
      const filas = disporFilas(itens, largura, 120 + sorte() * 200, Math.round(sorte() * 12))
      expect(filas.flatMap((f) => f.itens).length).toBe(n)
      for (const fila of filas) {
        for (const item of fila.itens) {
          const desenho = encaixar(item.racio, item.largura, item.altura)
          expect(desenho.largura / desenho.altura).toBeCloseTo(item.racio, 6)
          expect(desenho.largura).toBeLessThanOrEqual(item.largura + 1e-6)
          expect(desenho.altura).toBeLessThanOrEqual(item.altura + 1e-6)
          expect(item.largura).toBeLessThanOrEqual(largura + 1e-6)
        }
      }
    }
  })

  it("an unknown or broken ratio takes a neutral 4:3 box", () => {
    expect(caixaDoItem(Number.NaN)).toBeCloseTo(4 / 3)
    expect(caixaDoItem(0)).toBeCloseTo(4 / 3)
  })
})
