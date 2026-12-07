import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The voice room on a wide screen, on the sheets (1.4.3).
 *
 * jsdom applies no CSS, so what the layout promises is read from the sheets:
 * above 1100 px the voice room keeps the members column on the right (the
 * sheet `screens.css` turns the column into a drawer at 1100 px and below),
 * and above 840 px the call has a 12 px gutter of its own, because the flat
 * skin zeroes the shell's gaps. Aurora brings back the 1.3.19 room grid at its
 * own weight (`aurora.gen.css`), so each rule has an Aurora twin in
 * `aurora.css`. The proof in a real browser is
 * `screens/chat/ChatScreen.chamada.medida.test.tsx`.
 */
const ler = (relativo: string): string =>
  readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
const pele = ler("./pele.css")
const aurora = ler("./aurora.css")

interface Regra {
  media: string
  selector: string
  corpo: string
}

/** Every rule of a sheet, with the `@media` condition it sits in ("" at the top level). */
function regras(folha: string, media = ""): Regra[] {
  const achadas: Regra[] = []
  let selector = ""
  let corpo = ""
  let profundidade = 0
  for (const c of folha) {
    if (c === "{" && ++profundidade === 1) {
      corpo = ""
      continue
    }
    if (c === "}" && --profundidade === 0) {
      const cabeca = selector.trim().replace(/\s+/g, " ")
      if (cabeca.startsWith("@media")) achadas.push(...regras(corpo, cabeca.slice("@media".length).trim()))
      else achadas.push({ media, selector: cabeca, corpo })
      selector = ""
      continue
    }
    if (profundidade === 0) selector += c
    else corpo += c
  }
  return achadas
}

/** The bodies of the rules with exactly this selector inside exactly this `@media`. */
function corpo(folha: string, media: string, selector: string): string {
  return regras(folha)
    .filter((r) => r.media === media && r.selector === selector)
    .map((r) => r.corpo)
    .join("\n")
}

const LARGO = "(min-width: 1101px)"
const COLUNA = ".app:not(.so-palco) .main.com-sala"
const AURORA = ':root[data-theme="aurora"]'

const linhas = (areas: string): string[] => [...areas.matchAll(/"([^"]*)"/g)].map((m) => m[1]!.trim().replace(/\s+/g, " "))

describe("the voice room keeps the members column on a wide screen", () => {
  it.each([
    ["pele.css", pele, ""],
    ["aurora.css", aurora, `${AURORA} `],
  ])("%s: above 1100 px the room grid has the column on the right, from the call down to the box", (_nome, folha, escopo) => {
    const grelha = corpo(folha, LARGO, `${escopo}${COLUNA}`)
    expect(grelha).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) 224px/)
    const areas = /grid-template-areas:([^;]*);/.exec(grelha)?.[1] ?? ""
    expect(linhas(areas)).toEqual([
      "banner banner",
      "topbar topbar",
      "call members",
      "pedido members",
      "intro members",
      "timeline members",
      "composer composer",
      "status status",
    ])
    // Eight areas, eight heights: the call keeps the room's `1fr` row.
    const alturas = /grid-template-rows:([^;]*);/.exec(grelha)?.[1]?.trim() ?? ""
    expect(alturas).toBe("auto auto minmax(0, 1fr) auto auto auto auto auto")
    expect(corpo(folha, LARGO, `${escopo}${COLUNA} > .members`)).toMatch(/display:\s*flex/)
  })

  it("only the stage keeps the room alone: the rules never match `.app.so-palco`", () => {
    for (const folha of [pele, aurora]) {
      const daColuna = regras(folha).filter((r) => r.selector.includes(".com-sala") && r.selector.includes("members"))
      expect(daColuna.length).toBeGreaterThan(0)
      for (const r of daColuna) {
        // At 1100 px and below only the open drawer (and its scrim) shows over the call (1.4.7, U22).
        if (r.media === "(max-width: 1100px)") expect(r.selector).toMatch(/\.members\.open|\.members-scrim/)
        else expect(r.media).toBe(LARGO)
        expect(r.selector).toMatch(/\.app:not\(\.so-palco[,)]/)
      }
    }
  })
})

describe("the call in a voice room has its own gutter on a wide screen", () => {
  it("pele.css: 12 px (--space-4) around the call, above 840 px", () => {
    expect(corpo(pele, "(min-width: 841px)", ".call.call-sala")).toMatch(/padding:\s*var\(--space-4\)/)
  })

  it("aurora.css: none, the Aurora shell already gives 12 px", () => {
    expect(corpo(aurora, "(min-width: 841px)", `${AURORA} .call.call-sala`)).toMatch(/padding:\s*0\s*;?/)
  })

  it("the phone keeps no gutter: no padding rule on .call.call-sala outside a wide @media", () => {
    for (const folha of [pele, aurora]) {
      const fora = regras(folha).filter((r) => r.selector.endsWith(".call.call-sala") && /padding/.test(r.corpo) && r.media !== "(min-width: 841px)")
      expect(fora).toEqual([])
    }
  })
})
