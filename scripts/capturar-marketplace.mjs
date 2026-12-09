/**
 * Screenshots of the Marketplace (12/2026): 1280 and 390 px, light and dark,
 * the page and the setup of the first bot. For before/after comparisons.
 *
 *   node scripts/check-marketplace.mjs          (builds the page it reads)
 *   node scripts/capturar-marketplace.mjs <folder> <prefix>
 *
 * It reads the page that `check-marketplace.mjs` built (a stub bridge, the real
 * stylesheet, no server, no account).
 */
import * as pw from "playwright"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const BUILD = join(HERE, ".saida-marketplace-148")
const OUT = resolve(process.argv[2] ?? join(HERE, "..", "capturas"))
const PREFIX = process.argv[3] ?? "marketplace"
if (!existsSync(join(BUILD, "index.html"))) {
  console.error("Run scripts/check-marketplace.mjs first: it builds the page.")
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })

const RUNS = [
  { name: "1280", context: { viewport: { width: 1280, height: 800 } }, phone: false },
  { name: "390", context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, phone: true },
]
const THEMES = [
  ["claro", "light"],
  ["escuro", "dark"],
]

const browser = await pw.chromium.launch({ headless: true })
for (const run of RUNS) {
  for (const [theme, label] of THEMES) {
    for (const web of [false, true]) {
      const ctx = await browser.newContext({ ...run.context, locale: "pt-PT", colorScheme: label })
      // The theme as the person chooses it: the device's preferences, read before the first paint.
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem("enclave.prefs", JSON.stringify({ ...JSON.parse(localStorage.getItem("enclave.prefs") ?? "{}"), tema: t }))
        } catch {}
      }, theme)
      const page = await ctx.newPage()
      await page.goto(`file://${join(BUILD, "index.html")}${web ? "?web" : ""}`)
      await page.waitForSelector(run.phone ? ".app.telemovel" : ".app", { timeout: 15_000 })
      if (run.phone) await page.locator("nav.separadores").getByRole("button", { name: /^Marketplace/ }).tap()
      else await page.getByRole("button", { name: "Marketplace" }).first().click()
      await page.waitForTimeout(600)
      const tag = `${PREFIX}-${run.name}-${label}${web ? "-browser" : ""}`
      await page.screenshot({ path: join(OUT, `${tag}.png`) })
      if (web) {
        await ctx.close()
        continue
      }
      // The setup of the first bot: the card itself, or (before 12/2026) its button.
      const card = page.locator(".marketplace-tile").first()
      if ((await card.count()) > 0) await card.click()
      else await page.getByRole("button", { name: "Juntar a uma comunidade" }).first().click()
      await page.getByRole("dialog").waitFor({ timeout: 5_000 }).catch(() => {})
      // The pointer away from the panel: a hover hint is not the panel's resting state.
      if (!run.phone) await page.mouse.move(0, 0)
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(OUT, `${tag}-setup.png`) })
      await ctx.close()
    }
  }
}
await browser.close()
console.log(`screenshots in ${OUT}`)
