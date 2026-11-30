import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The video player with reduced motion: the controls still fade, slower.
 *
 * The reduced motion rule (Windows with animation effects off runs with reduced
 * motion): nothing stops, it moves slower. The universal rule in `base.css`
 * zeroes every transition with `!important`, and the aurora sheet has a copy
 * of it scoped to `:root[data-theme="aurora"] *`. The player's sheet answers
 * both: it is imported after `base.css`, and its selectors start with `:root`
 * so they are more specific than the aurora copy.
 */
const ler = (relativo: string): string => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), "utf8")
const semComentarios = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "")
const leitor = semComentarios(ler("./leitorDeVideo.css"))
const entrada = semComentarios(ler("../styles.css"))

const blocosReduzidos = (css: string): string[] =>
  [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)[^{]*\{((?:(?!\n\})[\s\S])*)\n\}/g)].map((m) => m[1] ?? "")
const regraEm = (css: string, seletor: string): string => {
  const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`${escapado}\\s*[,{][^}]*\\}`).exec(css)?.[0] ?? ""
}
const ms = (texto: string): number => {
  const m = /([\d.]+)(ms|s)\b/.exec(texto)
  if (!m) return Number.NaN
  return m[2] === "s" ? Number(m[1]) * 1000 : Number(m[1])
}

describe("leitor de vídeo, movimento reduzido: nada pára, anda mais devagar", () => {
  it("a folha entra depois de base.css", () => {
    const base = entrada.indexOf('@import "./styles/base.css"')
    const propria = entrada.indexOf('@import "./styles/leitorDeVideo.css"')
    expect(base).toBeGreaterThanOrEqual(0)
    expect(propria).toBeGreaterThan(base)
  })

  it("os controlos desvanecem mais devagar, com !important e acima da cópia da aurora", () => {
    const normal = regraEm(leitor, "\n.leitor-controlos")
    const tempoNormal = ms(/transition:\s*opacity\s+([^;]+);/.exec(normal)?.[1] ?? "")
    expect(tempoNormal).toBeGreaterThan(0)

    const blocos = blocosReduzidos(leitor)
    expect(blocos.length).toBeGreaterThan(0)
    const reduzida = blocos.map((b) => regraEm(b, ":root .leitor-de-video .leitor-controlos")).find(Boolean) ?? ""
    expect(reduzida).toMatch(/transition-duration:\s*[\d.]+m?s !important/)
    expect(ms(/transition-duration:\s*([^;]+);/.exec(reduzida)?.[1] ?? "")).toBe(tempoNormal * 2)
  })

  it("os botões e as barras também andam, ao dobro de --dur-fast", () => {
    const tokens = semComentarios(ler("./tokens.css"))
    const rapido = ms(/--dur-fast:\s*([^;]+);/.exec(tokens)?.[1] ?? "")
    const bloco = blocosReduzidos(leitor).join("\n")
    for (const seletor of [":root .leitor-de-video .leitor-botao", ":root .leitor-de-video .leitor-barra", ":root .leitor-de-video .leitor-volume"]) {
      expect(bloco).toContain(seletor)
    }
    const regra = /:root \.leitor-de-video \.leitor-volume\s*\{([^}]*)\}/.exec(bloco)?.[1] ?? ""
    expect(regra).toMatch(/!important/)
    expect(ms(/transition-duration:\s*([^;]+);/.exec(regra)?.[1] ?? "")).toBe(rapido * 2)
  })

  it("nada pára: nem `transition: none`, nem durações a zero", () => {
    for (const bloco of blocosReduzidos(leitor)) {
      expect(bloco).not.toMatch(/transition:\s*none/)
      expect(bloco).not.toMatch(/transition-duration:\s*0m?s/)
      expect(bloco).not.toMatch(/animation:\s*none/)
    }
  })
})
