import { describe, expect, it } from "vitest"
import { calcularJanela } from "./useJanelaVirtual.js"

/**
 * The virtual window of a long feed (slice H): only the cards near the screen
 * are drawn; spacers above and below keep the scroll height. Pure: no DOM.
 */
describe("calcularJanela", () => {
  const alturas = (n: number, h = 500): (number | undefined)[] => Array.from({ length: n }, () => h)

  it("at the top: the first screen and the margin, a spacer for the rest", () => {
    const j = calcularJanela(alturas(200), 500, 0, 800, 1000)
    expect(j.inicio).toBe(0)
    expect(j.fim).toBe(4) // 0..3 cover 0..2000 px = screen 800 + margin 1000
    expect(j.antes).toBe(0)
    expect(j.depois).toBe((200 - 4) * 500)
  })

  it("in the middle: spacers above and below add up to the whole height", () => {
    const j = calcularJanela(alturas(200), 500, 50_000, 800, 1000)
    expect(j.inicio).toBe(98) // 49 000 px of margin above: item 98 starts at 49 000
    expect(j.antes).toBe(98 * 500)
    expect(j.antes + (j.fim - j.inicio) * 500 + j.depois).toBe(200 * 500)
  })

  it("measured heights win over the estimate", () => {
    const medidas = alturas(10, 100)
    medidas[0] = 2000
    const j = calcularJanela(medidas, 100, 2050, 200, 0)
    expect(j.inicio).toBe(1)
    expect(j.antes).toBe(2000)
  })

  it("never an empty window, and never past the end", () => {
    const j = calcularJanela(alturas(3), 500, 99_999, 800, 0)
    expect(j.fim).toBe(3)
    expect(j.inicio).toBeLessThan(j.fim)
    expect(j.depois).toBe(0)
    expect(calcularJanela([], 500, 0, 800, 0)).toEqual({ inicio: 0, fim: 0, antes: 0, depois: 0 })
  })
})
