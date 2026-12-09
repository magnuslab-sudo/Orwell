// @vitest-environment node
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/** T55: under reduced motion every Explore animation still runs, slower and smaller; none is `none`. */
const css = readFileSync(fileURLToPath(new URL("./explorarScreen.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
const reduzido = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? ""
const ms = (texto: string): number => Number(/(\d+)ms/.exec(texto)?.[1])
const regra = (fonte: string, seletor: string): string => new RegExp(`${seletor.replace(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(fonte)?.[1] ?? ""

describe("Explore under reduced motion: nothing stops, it moves slower", () => {
  it.each([
    [".explorar-cartao", "explorar-entra"],
    [".explorar-folha", "explorar-folha-abre"],
  ])("%s has a calm version, with !important, at least three times slower", (seletor, nome) => {
    const calma = regra(reduzido, seletor)
    expect(calma).toMatch(new RegExp(`animation:\\s*${nome}-calma \\d+ms[^;]*!important`))
    expect(calma).not.toMatch(/animation:\s*none/)
    expect(ms(calma)).toBeGreaterThanOrEqual(ms(regra(css, seletor)) * 3)
  })
})
