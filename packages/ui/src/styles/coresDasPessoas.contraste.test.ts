import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { CORES_DAS_PESSOAS } from "../lib/corDaPessoa.js"

/**
 * The default avatar colours (1.3.40), measured from the sheets, in the three themes.
 *
 * The initial is text: its ink passes 4.5:1 on every fill. The round face is a
 * graphic that tells people apart: every fill passes 3:1 on every surface a
 * face sits on (WCAG 1.4.11). Aurora is read from its own root (the generated
 * sheet and the hand sheet) over the dark values, and its translucent panels
 * are laid over its darkest and its lightest solid ground.
 */
const ler = (relativo: string): string =>
  readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
const tokens = ler("./tokens.css")

function corpo(folha: string, selector: string): string {
  const inicio = folha.indexOf(`${selector} {`)
  if (inicio < 0) throw new Error(`falta ${selector}`)
  const abre = folha.indexOf("{", inicio)
  return folha.slice(abre + 1, folha.indexOf("}", abre))
}
function valores(texto: string): Map<string, string> {
  return new Map([...texto.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]))
}

const escuro = valores(corpo(tokens, ":root"))
const claroEscolhido = valores(corpo(tokens, ':root[data-theme="claro"]'))
const claroDoSistema = valores(corpo(tokens, '  :root[data-theme="sistema"]'))
const claro = new Map([...escuro, ...claroEscolhido])
const auroraRaiz = ':root[data-theme="aurora"]:root'
const aurora = new Map([
  ...escuro,
  ...valores(corpo(ler("./aurora.gen.css"), auroraRaiz)),
  ...valores(corpo(ler("./aurora.css"), auroraRaiz)),
])

type Rgb = readonly [number, number, number]

/** A colour as RGB, following `var()`; a translucent `rgba()` laid over `chao`. */
function cor(tema: Map<string, string>, nome: string, chao: Rgb = [0, 0, 0]): Rgb {
  let valor = tema.get(nome) ?? ""
  for (let passo = 0; passo < 8; passo++) {
    const m = /^var\((--[a-z0-9-]+)\)$/.exec(valor)
    if (!m) break
    valor = tema.get(m[1] as string) ?? ""
  }
  const rgba = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(valor)
  if (rgba) {
    const a = rgba[4] === undefined ? 1 : Number(rgba[4])
    return [0, 1, 2].map((i) => Number(rgba[i + 1]) * a + (chao[i] as number) * (1 - a)) as unknown as Rgb
  }
  const m = /^#([0-9a-f]{6})$/i.exec(valor)
  if (!m) throw new Error(`${nome} não é uma cor que se meça: ${valor}`)
  const n = Number.parseInt(m[1] as string, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}
function luminancia([r, g, b]: Rgb): number {
  const linear = (c: number): number => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}
function contraste(a: Rgb, b: Rgb): number {
  const [x, y] = [luminancia(a), luminancia(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const PESSOAS = Array.from({ length: CORES_DAS_PESSOAS }, (_, i) => `--pessoa-${i}`)
const SOLIDAS = ["--fundo", "--vidro-solido", "--bg-main", "--bg-raised", "--bg-hover", "--flutuante", "--poco"]

describe("as cores das caras sem foto", () => {
  it("há uma para cada lugar da paleta, e nenhuma é o cinzento de quem está desligado", () => {
    for (const nome of PESSOAS) expect(escuro.get(nome), nome).toMatch(/^var\(--tinta-[a-z]+\)$/)
    expect(escuro.has(`--pessoa-${CORES_DAS_PESSOAS}`)).toBe(false)
    expect([...escuro.values()]).not.toContain("var(--tinta-grey)")
    const distintas = new Set(PESSOAS.map((nome) => escuro.get(nome)))
    expect(distintas.size).toBe(CORES_DAS_PESSOAS)
  })

  it("o claro escolhido e o do sistema têm a mesma tinta", () => {
    expect(claroDoSistema.get("--tinta-da-pessoa")).toBe(claroEscolhido.get("--tinta-da-pessoa"))
  })

  describe.each([
    ["escuro", escuro],
    ["claro", claro],
  ] as const)("no tema %s", (_nome, tema) => {
    it.each(PESSOAS)("a inicial passa 4,5:1 sobre %s, e a cara passa 3:1 sobre todas as superfícies", (nome) => {
      const fundo = cor(tema, nome)
      expect(contraste(cor(tema, "--tinta-da-pessoa"), fundo)).toBeGreaterThanOrEqual(4.5)
      for (const s of SOLIDAS) expect(contraste(fundo, cor(tema, s)), `${nome} sobre ${s}`).toBeGreaterThanOrEqual(3)
    })
  })

  describe("no tema aurora", () => {
    const solidas = ["--fundo", "--vidro-solido", "--bg-main", "--bg-raised", "--bg-hover"]
    const translucidas = ["--vidro", "--poco", "--flutuante", "--painel-tinta", "--painel-claro", "--painel-poco", "--painel-interior"]
    const chaos = solidas.map((s) => cor(aurora, s))
    const maisClaro = chaos.reduce((a, b) => (luminancia(b) > luminancia(a) ? b : a))
    const maisEscuro = chaos.reduce((a, b) => (luminancia(b) < luminancia(a) ? b : a))

    it.each(PESSOAS)("a inicial passa 4,5:1 sobre %s, e a cara passa 3:1 sobre todas as superfícies", (nome) => {
      const fundo = cor(aurora, nome)
      expect(contraste(cor(aurora, "--tinta-da-pessoa"), fundo)).toBeGreaterThanOrEqual(4.5)
      for (const s of solidas) expect(contraste(fundo, cor(aurora, s)), `${nome} sobre ${s}`).toBeGreaterThanOrEqual(3)
      for (const s of translucidas) {
        for (const chao of [maisEscuro, maisClaro]) {
          expect(contraste(fundo, cor(aurora, s, chao)), `${nome} sobre ${s}`).toBeGreaterThanOrEqual(3)
        }
      }
    })
  })
})
