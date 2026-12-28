/**
 * The post menu (1.4.16, F16) in real browsers.
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-post-menu.mjs
 *   E2E_MOTORES=webkit node --dns-result-order=ipv4first scripts/e2e-post-menu.mjs
 *
 * In each engine, ONE AT A TIME, three fresh accounts: Ana and Bruno are friends, Carla is not.
 *  1. Ana posts in her feed. The post's "…" (More actions) opens by keyboard: Copy link, Copy
 *     text ‖ Edit, Delete post; Escape closes it and gives the focus back to the "…".
 *  2. Copy link gives `/app/m#/publicacao/<Ana>/<id>`.
 *  3. Bruno (a friend: the post is on his device) clicks that link inside the app: Ana's page
 *     opens with the post open in it.
 *  4. Carla (not a friend) clicks it: Error 915, and no post.
 *  5. At 390 px the "…" is a 44 px target.
 *
 * 1.4.16 (F20): Ana's post has a title, written in the one title field ("Título"); Bruno sees it
 * as the post's title. A post without a title shows none.
 *
 * ALL LOCAL AND DISPOSABLE (`servidor-descartavel.mjs`), ports 8584 and 8585.
 */
import { chromium, firefox, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { aceitarAmizade, clicarNaApp, contasDoServidor, dentro, espera, pedirAmizade, verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const FRASE = "frase-de-verificacao-2026"
const MOTORES = (process.env.E2E_MOTORES ?? "chromium,webkit,firefox").split(",").map((m) => m.trim()).filter(Boolean)
const TIPOS = { chromium, webkit, firefox }
/** `errors.codigo(915)` in pt.ts, built as the interface builds it. */
const ERRO_915 = ["Erro", 915].join(" ")
const { check, resumo } = verificador()

const srv = await levantarServidor({ frente: 8584, servidor: 8585, sfu: 0, etiqueta: "post-menu" })
const browsers = []
/** Every page, for a screenshot when the script stops early. */
const paginas = []

async function abrir(tipo, nome) {
  const b = await tipo.launch({ headless: true })
  browsers.push(b)
  const ctx = await b.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 } })
  const page = await ctx.newPage()
  paginas.push({ nome, page })
  const erros = []
  page.on("pageerror", (erro) => erros.push(`${nome}: ${erro.message}`))
  // The copied text, read back: the web copies through `navigator.clipboard.writeText`.
  await ctx.addInitScript(() => {
    window.__copiado = null
    try {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (texto) => void (window.__copiado = texto) } })
    } catch {}
  })
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  await criarConta(page, { nome, frase: FRASE, servidor: srv.NOME, canalOficial: false })
  await dentro(page)
  return { page, erros }
}

/** The post editor: a rich text box named by its placeholder sentence (not a `placeholder` attribute). */
const caixaDaPublicacao = (page) => page.getByRole("textbox", { name: /Escreve uma publicação/ }).first()

/** The feed, in the List view on a computer: the full composer and one card per post (Grid is the default). */
async function feed(page) {
  await page.getByRole("button", { name: "Feed", exact: true }).first().click()
  const lista = page.getByRole("radio", { name: "Lista", exact: true })
  if (await lista.isVisible().catch(() => false)) await lista.click()
  await caixaDaPublicacao(page).waitFor({ timeout: 30_000 })
}

const cartao = (page, texto) => page.locator(".card.post").filter({ hasText: texto }).first()

try {
  for (const motor of MOTORES) {
    console.log(`\n=== ${motor} ===`)
    const texto = `Menu da publicação em ${motor}`
    const antes = contasDoServidor(srv.base).length
    const ana = await abrir(TIPOS[motor], "Ana")
    const bruno = await abrir(TIPOS[motor], "Bruno")
    const carla = await abrir(TIPOS[motor], "Carla")
    const enderecoAna = contasDoServidor(srv.base)[antes]
    await pedirAmizade(bruno.page, enderecoAna)
    check(`${motor}: a Ana aceita a amizade do Bruno`, (await aceitarAmizade(ana.page)) >= 0)

    // 1. Ana posts; the "…" by keyboard.
    await feed(ana.page)
    const titulo = `Título em ${motor}`
    await ana.page.getByRole("textbox", { name: "Título", exact: true }).fill(titulo)
    await caixaDaPublicacao(ana.page).click()
    await ana.page.keyboard.type(texto)
    await ana.page.getByRole("button", { name: "Publicar" }).click()
    await cartao(ana.page, texto).waitFor({ timeout: 60_000 })
    const mais = cartao(ana.page, texto).getByRole("button", { name: "Mais acções", exact: true })
    check(`${motor}: o "…" diz Mais acções e abre um menu`, (await mais.getAttribute("aria-haspopup")) === "menu")
    // In front, as the tab a person uses: a page behind another draws no frame, and the defect below never shows there.
    await ana.page.bringToFront()
    await mais.focus()
    await ana.page.keyboard.press("Enter")
    const itens = await ana.page.getByRole("menuitem").allInnerTexts()
    check(`${motor}: Copiar link, Copiar texto, Editar, Apagar publicação`, JSON.stringify(itens.map((t) => t.trim())) === JSON.stringify(["Copiar link", "Copiar texto", "Editar", "Apagar publicação"]), JSON.stringify(itens))
    await ana.page.keyboard.press("Escape")
    check(`${motor}: Escape fecha e devolve o foco ao "…"`, (await ana.page.getByRole("menuitem").count()) === 0 && (await mais.evaluate((b) => b === document.activeElement)))

    // 2. Copy link.
    /*
      A mouse press on the "…" right after Escape gave it the focus back (1.4.17). WebKit does not focus a
      button on a press, so the focus left the card; the card has `content-visibility: auto`, and WebKit then
      skipped its content in the hit test: the release and the click landed on the card and no menu opened.
      A card under the pointer is always drawn now (`vistasDoFeed.css`). One click, in every engine.
    */
    const copiar = ana.page.getByRole("menuitem", { name: "Copiar link", exact: true })
    // Pressed and released as a hand does, 120 ms apart, so a frame is drawn between the two.
    const alvo = await mais.boundingBox()
    await ana.page.mouse.move(alvo.x + alvo.width / 2, alvo.y + alvo.height / 2)
    await ana.page.mouse.down()
    await ana.page.waitForTimeout(120)
    await ana.page.mouse.up()
    check(`${motor}: um clique no "…" depois do Escape abre o menu`, await copiar.waitFor({ timeout: 5_000 }).then(() => true, () => false))
    await copiar.click()
    const ligacao = await ana.page.evaluate(() => window.__copiado)
    check(`${motor}: Copiar link dá o link da publicação`, typeof ligacao === "string" && ligacao.includes("/app/m#/publicacao/"), String(ligacao))

    // 3. Bruno, a friend, has the post.
    await feed(bruno.page)
    check(`${motor}: o Bruno recebe a publicação`, await cartao(bruno.page, texto).waitFor({ timeout: 60_000 }).then(() => true, () => false))
    const tituloVisto = (await bruno.page.locator(".card.post h3.post-title").first().textContent().catch(() => "")) ?? ""
    check(`${motor}: com o título da Ana (F20)`, tituloVisto.trim() === titulo, tituloVisto)
    check(`${motor}: e só essa publicação tem título`, (await bruno.page.locator(".card.post h3.post-title").count()) === 1)
    await clicarNaApp(bruno.page, ligacao)
    check(
      `${motor}: no Bruno, o link abre a publicação na página da Ana`,
      // The person page draws the open post in place (`.pessoa-publicacao`), with "Voltar ao perfil".
      await bruno.page.locator(".pessoa-publicacao").filter({ hasText: texto }).first().waitFor({ timeout: 15_000 }).then(() => true, () => false),
    )

    // 4. Carla, not a friend, has not.
    await clicarNaApp(carla.page, ligacao)
    check(`${motor}: na Carla, o link dá o Erro 915`, await carla.page.getByText(ERRO_915).first().waitFor({ timeout: 15_000 }).then(() => true, () => false))
    check(`${motor}: e a Carla não vê a publicação`, (await carla.page.getByText(texto).count()) === 0)

    // 5. 390 px: a 44 px target; the profile sheet has no red button.
    await ana.page.setViewportSize({ width: 390, height: 844 })
    await espera(500)
    await ana.page.getByRole("button", { name: "Mais acções", exact: true }).first().waitFor({ timeout: 15_000 }).catch(() => {})
    const caixa = await ana.page.getByRole("button", { name: "Mais acções", exact: true }).first().boundingBox()
    check(`${motor} 390px: o "…" tem 44 px ou mais`, caixa !== null && caixa.width >= 44 && caixa.height >= 44, JSON.stringify(caixa))
    check(`${motor}: nenhum erro de página`, [...ana.erros, ...bruno.erros, ...carla.erros].length === 0, [...ana.erros, ...bruno.erros, ...carla.erros].slice(0, 3).join(" | "))
    for (const b of browsers.splice(0)) await b.close().catch(() => {})
  }
} catch (erro) {
  // The first line and the locator Playwright was waiting for, so the step that stopped is named.
  const linhas = String(erro?.message ?? erro).split("\n")
  check("o guião chegou ao fim", false, [linhas[0], linhas.find((l) => l.includes("waiting for"))?.replace(/\u001b\[\d+m/g, "").trim()].filter(Boolean).join(" | "))
  for (const { nome, page } of paginas) await page.screenshot({ path: `capturas/post-menu-parou-${nome}.png` }).catch(() => {})
} finally {
  for (const b of browsers) await b.close().catch(() => {})
  srv.fechar()
}
process.exit(resumo() ? 0 : 1)
