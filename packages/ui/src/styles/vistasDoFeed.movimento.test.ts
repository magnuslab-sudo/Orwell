import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/*
  The rule: with reduced motion, nothing stops; it moves more slowly. The
  universal rule in `base.css` sets every duration to near zero, so the feed
  sheet must come after it and set longer durations with `!important` for the
  feed's own motion: view switch, tile hover, sheets, the filmstrip scroll,
  the reaction set.
*/
const ler = (relativo: string): string => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), "utf8")
const semComentarios = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "")
const feed = semComentarios(ler("./vistasDoFeed.css"))
const entrada = ler("../styles.css")

const blocoReduzido = (): string => /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\n\}/.exec(feed)?.[1] ?? ""

describe("vistasDoFeed.css under reduced motion: slower, never off", () => {
  it("comes after base.css", () => {
    expect(entrada.indexOf('@import "./styles/vistasDoFeed.css"')).toBeGreaterThan(entrada.indexOf('@import "./styles/base.css"'))
  })

  it.each([".seletor-de-vista button", ".ladrilho", ".proxima", ".reagir-conjunto", ".reagir-opcao", ".proximas-lista"])(
    "%s keeps moving, with a longer duration that wins",
    (seletor) => {
      const bloco = blocoReduzido()
      const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const regra = new RegExp(`${escapado}[^{]*\\{([^}]*)\\}`).exec(bloco)?.[1] ?? ""
      expect(regra).toMatch(/(transition|animation)-duration:\s*\d{3,}ms\s*!important/)
    },
  )

  it("the filmstrip scrolls smoothly, slower, instead of jumping", () => {
    expect(blocoReduzido()).toMatch(/scroll-behavior:\s*smooth\s*!important/)
  })
})
