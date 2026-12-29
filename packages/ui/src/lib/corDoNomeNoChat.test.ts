import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { corDoNomeNoChat, ROLE_COLOUR_HEX } from "./roleColours.js"

const luz = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe("the colour of a name in the chat", () => {
  const cargos = { fundador: "@ana:s", corDoFundador: "#111111", admins: new Set(["@bia:s"]), corDoAdmin: "#222222" }

  it("the founder and admins show their role's colour, everyone else the colour of the role they were given", () => {
    expect(corDoNomeNoChat("@ana:s", cargos, "#333333")).toBe("#111111")
    expect(corDoNomeNoChat("@bia:s", cargos, "#333333")).toBe("#222222")
    expect(corDoNomeNoChat("@rui:s", cargos, "#333333")).toBe("#333333")
    expect(corDoNomeNoChat("@rui:s", cargos, undefined)).toBeUndefined()
  })

  it("a founder or admin whose built-in role has no colour keeps the colour of a given role", () => {
    const sem = { ...cargos, corDoFundador: undefined, corDoAdmin: undefined }
    expect(corDoNomeNoChat("@ana:s", sem, "#333333")).toBe("#333333")
    expect(corDoNomeNoChat("@bia:s", sem, "#333333")).toBe("#333333")
  })

  it("outweighs the theme's rule for the author, and stays readable on the light theme", () => {
    const css = readFileSync(join(import.meta.dirname, "../styles/components.css"), "utf8")
    expect(css).toContain(":root[data-theme] .message header .author.com-cargo")
    const parte = Number(/color-mix\(in srgb, var\(--role-tint\) (\d+)%, black\)/.exec(css)?.[1]) / 100
    for (const hex of Object.values(ROLE_COLOUR_HEX)) {
      const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) * parte)
      // #e3e5e8: `--bg-hover`, the darkest surface a message sits on in the light theme.
      expect((luz([0xe3, 0xe5, 0xe8]) + 0.05) / (luz(rgb) + 0.05), hex).toBeGreaterThanOrEqual(4.5)
    }
  })
})
