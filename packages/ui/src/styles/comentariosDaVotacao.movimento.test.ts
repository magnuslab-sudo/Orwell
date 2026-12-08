import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The poll comment thread with reduced motion (12/2026): nothing stops, it moves slower.
 * The universal rule in `base.css` zeroes every animation with `!important`; the thread
 * has a calm version with its own `!important`, at least three times slower, shorter,
 * and only `transform` and `opacity`. And the sheet is imported after `base.css`.
 */
const ler = (relativo: string): string => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), "utf8")
const folha = ler("./comentariosDaVotacao.css").replace(/\/\*[\s\S]*?\*\//g, "")
const reduzido = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\n\}/.exec(folha)?.[1] ?? ""
const fotogramas = (nome: string): string => new RegExp(`@keyframes ${nome}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(folha)?.[1] ?? ""
const ms = (texto: string): number => Number(/(\d+)ms/.exec(texto)?.[1])

describe("comentários da votação com movimento reduzido: nada pára, anda mais devagar", () => {
  it("tem uma versão calma com !important, pelo menos três vezes mais lenta, nunca `none`", () => {
    const normal = /\.votacao-comentarios\s*\{([^}]*)\}/.exec(folha)?.[1] ?? ""
    const calma = /\.votacao-comentarios\s*\{([^}]*)\}/.exec(reduzido)?.[1] ?? ""
    expect(calma).toMatch(/animation:\s*votacao-comentarios-entra-calma \d+ms[^;]*!important/)
    expect(calma).not.toMatch(/animation:\s*none/)
    expect(ms(calma)).toBeGreaterThanOrEqual(ms(normal) * 3)
  })

  it("só mexe em transform e opacity, e a calma anda menos", () => {
    for (const nome of ["votacao-comentarios-entra", "votacao-comentarios-entra-calma"]) {
      const f = fotogramas(nome)
      expect(f, nome).not.toBe("")
      expect([...f.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]).filter((p) => p !== "transform" && p !== "opacity"), nome).toEqual([])
    }
    expect(fotogramas("votacao-comentarios-entra-calma")).toContain("translateY(-2px)")
    expect(fotogramas("votacao-comentarios-entra")).toContain("translateY(-6px)")
  })

  it("entra na folha de estilos depois de base.css", () => {
    const entrada = ler("../styles.css")
    expect(entrada.indexOf('@import "./styles/comentariosDaVotacao.css"')).toBeGreaterThan(entrada.indexOf('@import "./styles/base.css"'))
  })
})
