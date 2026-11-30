import { describe, expect, it } from "vitest"
import { parseFormattingReference } from "../testes/formattingReference.js"
import { analisarFormatacao } from "./formatacao.js"

/**
 * UX-1: one valid body of 16 000 characters (the schema limit) froze every
 * reader for minutes, because each opening mark searched to the end of the
 * text and asked every protected zone at every step. These tests hold the
 * parser to linear time and to the exact tree of the old parser.
 */

/** A small seeded generator, so a failure prints a body that can be replayed. */
function generator(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const PIECES = ["*", "**", "~", "~~", "|", "||", "`", "a", " ", "w", ".", "@", "www.a ", "https://x.pt/a*b ", "@a-b-c-d:x.pt "]

function randomBody(next: () => number, length: number): string {
  let body = ""
  while (body.length < length) body += PIECES[Math.floor(next() * PIECES.length)]
  return body.slice(0, length)
}

function timed(body: string): number {
  const start = performance.now()
  analisarFormatacao(body)
  return performance.now() - start
}

describe("analisarFormatacao in linear time (UX-1)", () => {
  it("parses the 16 000-character body of the audit in under 50 ms", () => {
    const body = "*a ".repeat(2133) + "www.a ".repeat(1600)
    expect(body.length).toBeLessThanOrEqual(16_000)
    analisarFormatacao("warm up")
    expect(timed(body)).toBeLessThan(50)
  })

  it("parses random 16 000-character bodies in under 50 ms", () => {
    const next = generator(7)
    for (let round = 0; round < 5; round++) {
      const body = randomBody(next, 16_000)
      expect(timed(body), body.slice(0, 80)).toBeLessThan(50)
    }
  })

  it("gives the same tree as the old parser on short bodies", () => {
    const next = generator(42)
    for (let round = 0; round < 3000; round++) {
      const body = randomBody(next, 1 + Math.floor(next() * 200))
      expect(analisarFormatacao(body), JSON.stringify(body)).toEqual(parseFormattingReference(body))
    }
  })

  it("gives the same tree as the old parser on the hand-written cases", () => {
    const cases = [
      "**forte** e *leve* e `código` e ~~riscado~~ e ||oculto||",
      "5 * 4 * 3",
      "*a * b*",
      "**vê https://a.pt**",
      "https://a.pt/x*y*z",
      "a~~b~~c",
      "`curl https://exemplo.pt`",
      "||vê https://exemplo.pt||",
      "***a***",
      "** a**",
      "*`a*`",
      "@a-b-c-d:x.pt *olá*",
    ]
    for (const body of cases) expect(analisarFormatacao(body), body).toEqual(parseFormattingReference(body))
  })

  it("keeps the budget out of reach of an honest long body", () => {
    const body = "**a** *b* ".repeat(1600)
    const tree = analisarFormatacao(body)
    expect(tree.filter((p) => p.tipo === "forte")).toHaveLength(1600)
  })

  it("draws a body as plain text when it passes the step budget", () => {
    expect(analisarFormatacao("*a* **b**", 3)).toEqual([{ tipo: "texto", texto: "*a* **b**" }])
  })
})
