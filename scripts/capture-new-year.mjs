/**
 * The new year fireworks (1.4.22), with the browser clock on 31 December, on a
 * disposable server (ports 8794 and 8795).
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/capture-new-year.mjs [output folder]
 *
 * The opening has nothing over it, and a Christmas greeting plays nothing. A new
 * year greeting plays the show over the conversation: at 1280 px in the three
 * themes, at 390 px, and with reduced motion, where it is slower and still moves.
 * Three captures of each show, then it is gone. With "Seasonal touches" off,
 * nothing plays.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"
import { criarConta, memorizarSessao } from "./conta.mjs"
import { abrirCanal, criarCanal, dentro, dizer, espera, ouviu, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const OUT = process.argv[2] ?? join(RAIZ, ".verify-data/new-year")
mkdirSync(OUT, { recursive: true })
const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8794, servidor: 8795, sfu: 0, etiqueta: "new-year" })
const browser = await chromium.launch({ headless: true })

/** The canvas, as the page sees it, and how much of it is painted. */
const show = (page) =>
  page.evaluate(() => {
    const c = document.querySelector("canvas.fireworks")
    if (!c) return null
    const style = getComputedStyle(c)
    const data = c.width > 0 && c.height > 0 ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : []
    let painted = 0
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted++
    return { hidden: c.getAttribute("aria-hidden"), pointer: style.pointerEvents, position: style.position, painted, all: data.length / 4 }
  })

async function greet(page, phrase, name) {
  // On a phone the tabs leave when the box has the focus: measure after that.
  await page.locator("textarea").first().focus()
  await espera(400)
  const box = await page.locator("textarea").first().boundingBox()
  await dizer(page, phrase)
  const seen = await page.waitForSelector("canvas.fireworks", { state: "attached", timeout: 5_000 }).then(() => true, () => false)
  check(`${name}: the show plays`, seen)
  const painted = []
  for (let i = 1; i <= 3; i++) {
    await espera(900)
    const now = await show(page)
    painted.push(now?.painted ?? 0)
    if (i === 1) check(`${name}: decoration only (aria-hidden, no pointer, fixed)`, now?.hidden === "true" && now?.pointer === "none" && now?.position === "fixed")
    if (now) check(`${name}: thin lines, never a lit area (${i})`, now.painted < now.all * 0.08, `${((100 * now.painted) / now.all).toFixed(1)} %`)
    await page.screenshot({ path: join(OUT, `${name}-${i}.png`) })
  }
  check(`${name}: it is drawn, and it moves`, painted.every((n) => n > 0) && new Set(painted).size > 1, painted.join(", "))
  const after = await page.locator("textarea").first().boundingBox()
  check(`${name}: the input bar did not move and keeps the focus`, Math.abs(box.y - after.y) < 1 && (await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA")))
  check(`${name}: then it is gone`, await page.waitForSelector("canvas.fireworks", { state: "detached", timeout: 12_000 }).then(() => true, () => false))
}

try {
  const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 } })
  const page = await ctx.newPage()
  await page.clock.install({ time: new Date(2026, 11, 31, 23, 50, 0) })
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  await page.waitForSelector(".abertura", { timeout: 15_000 })
  await espera(1_200)
  check("the opening has nothing over it", (await page.locator(".abertura").count()) > 0 && (await page.locator("canvas").count()) === 0)
  await page.screenshot({ path: join(OUT, "opening.png") })
  await criarConta(page, { nome: "Ana", servidor: srv.NOME })
  await dentro(page)
  await memorizarSessao(page)
  await criarCanal(page, "passagem")
  await dizer(page, "Merry Christmas!")
  await ouviu(page, "Merry Christmas!")
  await espera(600)
  check("a Christmas greeting plays nothing", (await show(page)) === null)

  await greet(page, "Happy new year!", "dark-1280")
  for (const [theme, phrase, name] of [
    ["claro", "Feliz ano novo!", "light-1280"],
    ["aurora", "Szczęśliwego Nowego Roku!", "aurora-1280"],
  ]) {
    await page.evaluate((t) => {
      const prefs = JSON.parse(localStorage.getItem("enclave.prefs") ?? "{}")
      localStorage.setItem("enclave.prefs", JSON.stringify({ ...prefs, tema: t, chosen: true }))
    }, theme)
    await page.reload({ waitUntil: "domcontentloaded" })
    await dentro(page)
    await abrirCanal(page, "passagem")
    await greet(page, phrase, name)
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.fastForward("00:31")
  await greet(page, "Bom ano novo!", "reduced-1280")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.setViewportSize({ width: 390, height: 844 })
  await espera(500)
  await abrirCanal(page, "passagem")
  await page.clock.fastForward("00:31")
  await greet(page, "Happy new year to all", "aurora-390")

  await page.evaluate(() => localStorage.setItem("enclave.seasonalTouches", "off"))
  await page.clock.fastForward("00:31")
  await dizer(page, "Happy new year again")
  await ouviu(page, "Happy new year again")
  await espera(600)
  check("Seasonal touches off: nothing plays", (await show(page)) === null)
} catch (error) {
  check("the script reached the end", false, String(error?.message ?? error).split("\n")[0])
}
await browser.close().catch(() => {})
srv.fechar()
process.exit(resumo() ? 0 : 1)
