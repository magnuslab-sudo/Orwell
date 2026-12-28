/**
 * A mouse press on a post's "…" right after Escape gave it the focus back (1.4.17).
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-post-menu-press.mjs
 *   E2E_MOTORES=webkit node --dns-result-order=ipv4first scripts/e2e-post-menu-press.mjs
 *
 * The open point of 1.4.16: in WebKit the press went to the "…" and the release and the
 * click went to the card, so no menu opened. The cause: WebKit does not focus a button on a
 * press, so the focus left the card; the card has `content-visibility: auto`, and WebKit then
 * left the card's content out of the hit test until a later frame. A card under the pointer,
 * or with the focus, is always drawn now (`vistasDoFeed.css`).
 *
 * One account, one page, in each engine, ONE AT A TIME. Three times: open the "…" by keyboard,
 * Escape, then press and release the mouse on it. Each event's target is recorded at the
 * capture phase, with a layout read, which is what made the defect show every time (4 of 4
 * before the fix). Checked: the press, the release and the click all land on the "…", and
 * the menu opens.
 *
 * ALL LOCAL AND DISPOSABLE (`servidor-descartavel.mjs`), ports 8586 and 8587.
 */
import { chromium, firefox, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { dentro, verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const MOTORES = (process.env.E2E_MOTORES ?? "chromium,webkit,firefox").split(",").map((m) => m.trim()).filter(Boolean)
const TIPOS = { chromium, webkit, firefox }
const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8586, servidor: 8587, sfu: 0, etiqueta: "post-menu-press" })
const browsers = []

try {
  for (const motor of MOTORES) {
    console.log(`\n=== ${motor} ===`)
    const b = await TIPOS[motor].launch({ headless: true })
    browsers.push(b)
    const ctx = await b.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 } })
    const page = await ctx.newPage()
    await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
    await criarConta(page, { nome: "Ana", frase: "frase-de-verificacao-2026", servidor: srv.NOME, canalOficial: false })
    await dentro(page)
    await page.getByRole("button", { name: "Feed", exact: true }).first().click()
    const lista = page.getByRole("radio", { name: "Lista", exact: true })
    if (await lista.isVisible().catch(() => false)) await lista.click()
    const caixa = page.getByRole("textbox", { name: /Escreve uma publicação/ }).first()
    await caixa.waitFor({ timeout: 30_000 })
    await caixa.click()
    await page.keyboard.type(`Um toque no menu em ${motor}`)
    await page.getByRole("button", { name: "Publicar" }).click()
    const cartao = page.locator(".card.post").filter({ hasText: `Um toque no menu em ${motor}` }).first()
    await cartao.waitFor({ timeout: 60_000 })
    const mais = cartao.getByRole("button", { name: "Mais acções", exact: true })

    // Each event's target, at the capture phase, with a layout read.
    await page.evaluate(() => {
      window.__alvos = []
      const nome = (e) => (e instanceof Element ? `${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]}` : "?")
      const ler = (evento) => {
        for (const e of document.querySelectorAll("*")) void e.scrollTop
        if (evento && ["pointerdown", "pointerup", "click"].includes(evento.type)) window.__alvos.push(`${evento.type}:${nome(evento.target)}`)
      }
      window.__ler = ler
      for (const tipo of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "focusout", "focusin"]) document.addEventListener(tipo, ler, true)
    })

    for (let vez = 1; vez <= 3; vez++) {
      await mais.focus()
      await page.keyboard.press("Enter")
      await page.getByRole("menuitem").first().waitFor({ timeout: 5_000 })
      await page.keyboard.press("Escape")
      const fechado = (await page.getByRole("menuitem").count()) === 0 && (await mais.evaluate((el) => el === document.activeElement))
      await page.evaluate(() => {
        window.__alvos.length = 0
        window.__ler()
      })
      const alvo = await mais.boundingBox()
      await page.mouse.move(alvo.x + alvo.width / 2, alvo.y + alvo.height / 2)
      await page.evaluate(() => window.__ler())
      await page.mouse.down()
      await page.evaluate(() => window.__ler())
      await page.mouse.up()
      const abriu = await page.getByRole("menuitem", { name: "Copiar link", exact: true }).waitFor({ timeout: 3_000 }).then(() => true, () => false)
      const alvos = await page.evaluate(() => window.__alvos)
      check(`${motor}, vez ${vez}: Escape devolve o foco ao "…"`, fechado)
      check(`${motor}, vez ${vez}: a pressão, a largada e o clique caem no "…"`, JSON.stringify(alvos) === JSON.stringify(["pointerdown:button.post-more", "pointerup:button.post-more", "click:button.post-more"]), alvos.join(" "))
      check(`${motor}, vez ${vez}: o menu abre com um clique`, abriu)
      await page.keyboard.press("Escape")
      await page.mouse.move(600, 760)
      await page.waitForTimeout(300)
    }
    await b.close()
  }
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
} finally {
  for (const b of browsers) await b.close().catch(() => {})
  await srv.fechar()
}
process.exit(resumo() ? 0 : 1)
