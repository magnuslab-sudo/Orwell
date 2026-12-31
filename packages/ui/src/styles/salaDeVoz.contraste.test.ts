import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The voice room dot (1.4.14, owner): free is a fluorescent green with a soft glow, in use a
 * REC red. One token pair per theme (`--voz-livre`, `--voz-rec`), so the dot holds 3:1 (WCAG
 * 1.4.11, a graphic that carries state) on the sidebar, the conversation and a row under the
 * cursor, in Dark, Light (chosen and from the system) and Aurora.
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


const TOKENS = ["--voz-livre", "--voz-rec"]
const SUPERFICIES = ["--bg-side", "--bg-main", "--bg-hover"]

describe("the voice room dot's colours (1.4.14)", () => {
  it("every theme names both tokens; the light theme chosen and from the system agree", () => {
    for (const nome of TOKENS) {
      expect(escuro.get(nome), `dark ${nome}`).toBeTruthy()
      expect(claroEscolhido.get(nome), `light ${nome}`).toBeTruthy()
      expect(claroDoSistema.get(nome), `system light ${nome}`).toBe(claroEscolhido.get(nome))
      expect(valores(corpo(ler("./aurora.css"), auroraRaiz)).get(nome), `aurora ${nome}`).toBeTruthy()
    }
  })

  describe.each([
    ["dark", escuro],
    ["light", claro],
    ["aurora", aurora],
  ] as const)("in %s", (_nome, tema) => {
    it.each(TOKENS)("%s holds 3:1 on the sidebar, the conversation and a hovered row", (nome) => {
      for (const s of SUPERFICIES) expect(contraste(cor(tema, nome), cor(tema, s)), `${nome} on ${s}`).toBeGreaterThanOrEqual(3)
    })
  })

  it("free and in use are told apart by more than colour: different hues, and the REC one pulses", () => {
    const ecras = ler("./screens.css")
    expect(ecras).toMatch(/\.room-glyph\.room-voz-livre\s*\{[^}]*color:\s*var\(--voz-livre\)/)
    expect(ecras).toMatch(/\.room-glyph\.room-voz-livre\s*\{[^}]*drop-shadow/)
    expect(ecras).toMatch(/\.room-glyph\.room-voz-rec\s*\{[^}]*color:\s*var\(--voz-rec\)/)
    expect(ecras).toMatch(/\.room-glyph\.room-voz-rec svg\s*\{[^}]*animation:\s*rec /)
  })

  it("Aurora keeps the dot over its 1.3.19 accent pulse, with the same reduced-motion rule", () => {
    const folha = ler("./aurora.css")
    expect(folha).toMatch(/\.room-glyph\.room-live\.room-voz-rec\s*\{[^}]*color:\s*var\(--voz-rec\)/)
    expect(folha).toMatch(/\.room-glyph\.room-live\.room-voz-rec svg\s*\{[^}]*animation:\s*rec 2\.4s/)
    expect(folha).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*:root\[data-theme="aurora"\] \.room-glyph\.room-live\.room-voz-rec svg\s*\{\s*animation:\s*rec-calmo 4\.8s steps\(12\) infinite !important/)
    expect(folha).toMatch(/\.room-glyph\.room-voz-livre\s*\{[^}]*color:\s*var\(--voz-livre\)/)
  })
})
