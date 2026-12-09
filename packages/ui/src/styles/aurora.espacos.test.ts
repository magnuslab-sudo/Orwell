import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { chromium, type Browser } from "playwright"
// @ts-expect-error: a plain script of the repository, without types.
import { NOME_DA_SAIDA, gerar } from "../../../../scripts/gerar-aurora-espacos.mjs"

/**
 * The Marketplace and Explore keep their spacing on Aurora (1.4.11).
 *
 * 1.3.19's reset, scoped (`:root[data-theme="aurora"] * { padding: 0; margin: 0 }`),
 * weighs more than a newer screen's class. Aurora is now applied from the
 * Marketplace, so that screen must look the same on Aurora as on Dark, space for
 * space. Measured in Chromium with today's full sheet.
 */
const AQUI = dirname(fileURLToPath(import.meta.url))
const ler = (nome: string): string => readFileSync(join(AQUI, nome), "utf8")
const folha = [...(ler("../styles.css") + ler("../styles-aurora.css")).matchAll(/@import "\.\/styles\/([A-Za-z.]+)\.css"/g)]
  .map((m) => (existsSync(join(AQUI, `${m[1]}.css`)) ? ler(`./${m[1]}.css`) : ""))
  .join("\n")

const HTML = `
  <main class="main marketplace-main com-coluna"><header class="topbar"><h1>Marketplace</h1></header>
    <div class="marketplace">
      <p class="marketplace-lead">Lead</p>
      <div class="marketplace-tabs" role="tablist"><button class="marketplace-tab" aria-selected="true">Temas</button><button class="marketplace-tab">Bots</button></div>
      <div class="marketplace-panel"><ul class="marketplace-grid">
        <li><button class="marketplace-tile"><span class="marketplace-tile-top"><span class="marketplace-tile-glyph">x</span><span class="marketplace-tile-badge">Oficial</span></span><span class="marketplace-tile-text"><span class="marketplace-tile-name">RSS</span><span class="marketplace-tile-what">Linha</span></span></button></li>
        <li><div class="marketplace-tile marketplace-tile-tema"><span class="marketplace-tile-top"><span class="marketplace-tile-glyph">x</span></span><span class="marketplace-tile-text"><span class="marketplace-tile-name">Aurora</span></span><button class="marketplace-tile-accao">Aplicar</button></div></li>
      </ul></div>
    </div>
  </main>
  <div class="explorar-procura"><input></div>
  <article class="explorar-cartao"><span class="explorar-inicial">A</span><h3>Nome</h3><p class="explorar-descricao">Texto</p><span class="explorar-membros">10</span></article>`

const MEDIDOS = [".marketplace", ".marketplace-tab", ".marketplace-tile", ".marketplace-tile-badge", ".marketplace-tile-tema", ".marketplace-tile-accao", ".marketplace-lead", ".explorar-procura", ".explorar-cartao", ".explorar-descricao"]

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
}, 60_000)
afterAll(async () => {
  await browser?.close()
})

async function espacos(tema: string): Promise<Record<string, string>> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  try {
    const page = await ctx.newPage()
    await page.setContent(`<!doctype html><html data-theme="${tema}"><head><style>${folha}</style></head><body>${HTML}</body></html>`)
    return await page.evaluate((seletores) => {
      const saida: Record<string, string> = {}
      for (const s of seletores) {
        const cs = getComputedStyle(document.querySelector(s) as Element)
        saida[s] = `${cs.padding} | ${cs.margin}`
      }
      return saida
    }, MEDIDOS)
  } finally {
    await ctx.close()
  }
}

describe("the Marketplace and Explore on Aurora", () => {
  it("the generated sheet is up to date (node scripts/gerar-aurora-espacos.mjs)", () => {
    expect(existsSync(join(AQUI, NOME_DA_SAIDA))).toBe(true)
    expect(ler(NOME_DA_SAIDA)).toBe(gerar((nome: string) => ler(nome)))
  })

  it("every measured element has the same padding and margin on Aurora as on Dark", async () => {
    const [escuro, aurora] = [await espacos("escuro"), await espacos("aurora")]
    expect(escuro[".marketplace-tile"]).not.toMatch(/^0px \|/)
    expect(aurora).toEqual(escuro)
  }, 60_000)
})
