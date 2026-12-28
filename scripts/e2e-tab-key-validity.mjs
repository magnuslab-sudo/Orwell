/**
 * A tab restored after its key expired asks for the password (A-4, 1.4.20), in
 * three engines and whatever the order of the page events.
 *
 *   npm run build && node scripts/vez.mjs -- node scripts/e2e-tab-key-validity.mjs
 *   E2E_MOTORES=firefox VOLTAS=3 node scripts/e2e-tab-key-validity.mjs
 *   REAL=1 node scripts/e2e-tab-key-validity.mjs   also waits 70 real seconds
 *
 * Each engine gives `pageshow` at its own moment: Firefox after the bridge
 * exists, the other two before. So each case also runs with a `pageshow` and a
 * `visibilitychange` fired by the page itself, just before every read of the
 * key: the worst order, in every engine.
 */
import { chromium, firefox, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { dentro, verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const TYPES = { chromium, firefox, webkit }
const ROUNDS = Number(process.env.VOLTAS ?? 4)
const port = Number(process.env.PORTA ?? 8924)
const srv = await levantarServidor({ frente: port, servidor: port + 1, etiqueta: "tab-key-validity" })
const { check, resumo } = verificador()
/** Another page of the same origin: the tab storage is the same, and the app does not run. */
const NEUTRAL = `http://${srv.NOME}/neutra`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

try {
  for (const engine of (process.env.E2E_MOTORES ?? "chromium,firefox,webkit").split(",")) {
    console.log(`\n=== ${engine}`)
    const browser = await TYPES[engine].launch()
    try {
      const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 800 } })
      const page = await ctx.newPage()
      await page.addInitScript(() => {
        let force = false
        try {
          force = sessionStorage.getItem("test-force-events") === "1"
        } catch {
          // Blocked storage: the forced order is off.
        }
        if (!force) return
        const read = Storage.prototype.getItem
        let firing = false
        Storage.prototype.getItem = function (name) {
          if (!firing && this === sessionStorage && String(name).startsWith("enclave-session-key")) {
            firing = true
            window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }))
            document.dispatchEvent(new Event("visibilitychange"))
            firing = false
          }
          return read.call(this, name)
        }
      })
      await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
      await criarConta(page, { nome: "Rui", servidor: srv.NOME, canalOficial: false })
      await dentro(page)
      await wait(1_500)

      const result = () =>
        Promise.race([
          dentro(page, 25_000).then(() => "opened", () => "no app"),
          page.locator('.gate input[type="password"]').first().waitFor({ timeout: 25_000 }).then(() => "asked", () => "no gate"),
        ])
      let kept = null
      /** Come back with this many milliseconds of validity left (negative: expired). */
      const comeBack = async (left, force) => {
        await page.goto(NEUTRAL, { waitUntil: "load" })
        kept ??= await page.evaluate(() => {
          const name = Object.keys(sessionStorage).find((key) => sessionStorage[key].startsWith('{"v":2'))
          return name ? { name, value: sessionStorage[name] } : null
        })
        if (!kept) throw new Error("the tab kept no key")
        await page.evaluate(
          ({ kept, left, force }) => {
            sessionStorage.setItem(kept.name, JSON.stringify({ ...JSON.parse(kept.value), until: Date.now() + left }))
            if (force) sessionStorage.setItem("test-force-events", "1")
            else sessionStorage.removeItem("test-force-events")
          },
          { kept, left, force },
        )
        await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
        return result()
      }

      check(`${engine}: a reload inside the validity opens with no password`, (await comeBack(30_000, false)) === "opened")
      for (let i = 1; i <= ROUNDS; i++) check(`${engine}: expired 3 days ago, asks for the password (${i})`, (await comeBack(-3 * 86_400_000, false)) === "asked")
      check(`${engine}: expired, with pageshow and visibilitychange before the read, asks`, (await comeBack(-3 * 86_400_000, true)) === "asked")
      check(`${engine}: valid, with the same events, opens`, (await comeBack(30_000, true)) === "opened")

      if (process.env.REAL === "1") {
        await page.evaluate(() => sessionStorage.removeItem("test-force-events"))
        await page.goto(NEUTRAL, { waitUntil: "load" })
        await wait(70_000)
        await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
        check(`${engine}: 70 real seconds on another page, asks for the password`, (await result()) === "asked")
      }
    } catch (error) {
      check(`${engine}: the script reached its end`, false, String(error?.message ?? error).split("\n").slice(0, 3).join(" | "))
    } finally {
      await browser.close().catch(() => {})
    }
  }
} finally {
  await srv.fechar()
}
process.exit(resumo() ? 0 : 1)
