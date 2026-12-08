/**
 * Official bots in two real tabs of one browser (1.4.8): only the tab that
 * owns the vault runs bots.
 *
 * 1. Ana creates "Clube" in tab A and adds the welcome bot (rules on) from the
 *    Marketplace. The bot gets its own account, Ana's session lets it in, its
 *    status says "A funcionar", and Ana reads the rules message from the bot.
 * 2. Tab B of the same origin waits ("Já tens o Orwell aberto noutro
 *    separador.") and shows no app and no bots.
 * 3. "Usar este separador": B owns the vault, A gives way. B's Marketplace
 *    shows the bot running; the rules message is still there once (the bot ran
 *    in one tab at a time, and its state came with the vault).
 * 4. In a browser the RSS card says to use the app for Windows or macOS.
 *
 *   npm run build && node scripts/e2e-bots-two-tabs.mjs
 *
 * All local and disposable. Ports 8861 (front) and 8862 (server).
 */
import { chromium } from "playwright"
import { criarConta } from "./conta.mjs"
import { ate, criarCanal, dentro, verificador } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const FRASE = "frase-de-verificacao-2026"
/** The community the script makes: its own name, not interface text. */
const CLUBE = "Clube"
const ESPERA = "Já tens o Orwell aberto noutro separador."
const USAR = "Usar este separador"
const REGRAS = `Regras do Clube ${Date.now().toString(36)}`

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8861, servidor: 8862, etiqueta: "bots-dois-separadores" })
const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 } })
const erros = []

async function abrirMarketplace(page) {
  await page.getByRole("button", { name: "Marketplace", exact: true }).first().click()
  await page.getByRole("tab", { name: "Bots" }).click()
}
// The bot's status, in the Marketplace's own column ("Os meus bots", 12/2026).
const estadoDoBot = (page) => page.getByRole("complementary", { name: "Os meus bots e os avisos deles" }).getByRole("status").first().textContent({ timeout: 2_000 }).catch(() => null)
/** A bot's tile: the whole tile is the button (12/2026). */
const tile = (page, nome) => page.locator(".marketplace-panel:not([hidden])").getByRole("button", { name: nome, exact: true })
const regrasVistas = (page) => page.locator(".message, .msg, [data-message-id]").filter({ hasText: REGRAS }).count()

try {
  const a = await ctx.newPage()
  a.on("pageerror", (e) => erros.push(`A: ${e.message}`))
  await a.goto(srv.APP, { waitUntil: "domcontentloaded" })
  await criarConta(a, { nome: "Ana", frase: FRASE, servidor: srv.NOME })
  await dentro(a)
  await criarCanal(a, CLUBE)

  // 1. The welcome bot, from the Marketplace of tab A.
  await abrirMarketplace(a)
  // In the browser the RSS tile opens the rule and the downloads, never the form (12/2026).
  await tile(a, "Feeds RSS").click()
  const folha = a.getByRole("dialog").filter({ hasText: "Só podes configurar este bot na app do Orwell." })
  check("no browser, o mosaico RSS abre a regra e as transferências", (await folha.getByRole("link").count()) === 2 && (await folha.getByLabel("Nome do bot").count()) === 0)
  await folha.getByRole("button", { name: "Fechar" }).click()
  await tile(a, "Boas-vindas e regras").click()
  const dialogo = a.getByRole("dialog")
  await dialogo.getByLabel(/^Regras/).fill(REGRAS)
  await dialogo.getByRole("button", { name: "Juntar o bot" }).click()
  await dialogo.waitFor({ state: "detached", timeout: 120_000 })
  const corre = await ate(async () => (await estadoDoBot(a)) === "A funcionar", 120_000, 500)
  check("separador A: o bot de boas-vindas está a funcionar", corre >= 0, `${corre} ms, estado ${await estadoDoBot(a)}`)
  await a.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  await a.locator(".channel-list, .sidebar").getByText(CLUBE, { exact: true }).first().click().catch(() => {})
  const leu = await ate(async () => (await a.locator("body").innerText()).includes(REGRAS), 90_000, 500)
  // The message in the conversation, from the bot (its author line is the bot's name, not Ana).
  const autor = await a.evaluate((regras) => {
    const no = [...document.querySelectorAll("li, article, [role=listitem]")].filter((el) => el.textContent?.includes(regras)).sort((x, y) => x.textContent.length - y.textContent.length)[0]
    return no ? no.textContent.replace(regras, "").replace(/\s+/g, " ").slice(0, 80) : null
  }, REGRAS)
  check("a Ana lê as regras publicadas pelo bot, no Clube (comunidade MLS)", leu >= 0 && autor !== null && autor.includes("Boas-vindas"), `${leu} ms, linha: ${autor}`)

  // 2. Tab B waits and runs nothing.
  const b = await ctx.newPage()
  b.on("pageerror", (e) => erros.push(`B: ${e.message}`))
  await b.goto(srv.APP, { waitUntil: "domcontentloaded" })
  const espera = await ate(async () => (await b.locator("body").innerText()).includes(ESPERA), 20_000, 500)
  check(`separador B espera ("${ESPERA}")`, espera >= 0)
  check("separador B não mostra a app nem os bots", (await b.getByRole("button", { name: "Marketplace", exact: true }).count()) === 0)

  // 3. B takes the vault: A gives way, B runs the bot, the rules stay one message.
  await b.getByRole("button", { name: USAR }).click()
  const campo = b.locator('.gate-card input[type="password"]').first()
  await campo.waitFor({ timeout: 30_000 })
  await campo.fill(FRASE)
  await b.getByRole("button", { name: "Entrar", exact: true }).click()
  await dentro(b)
  const cedeu = await ate(async () => (await a.locator("body").innerText()).includes(ESPERA), 20_000, 500)
  check("o separador A cede", cedeu >= 0)
  await abrirMarketplace(b)
  const correB = await ate(async () => (await estadoDoBot(b)) === "A funcionar", 120_000, 500)
  check("separador B: o bot está a funcionar (só o dono do cofre corre bots)", correB >= 0, `${correB} ms, estado ${await estadoDoBot(b)}`)
  await b.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  await b.locator(".channel-list, .sidebar").getByText(CLUBE, { exact: true }).first().click().catch(() => {})
  await ate(async () => (await b.locator("body").innerText()).includes(REGRAS), 60_000, 500)
  await new Promise((r) => setTimeout(r, 8_000))
  const vezes = ((await b.locator("body").innerText()).match(new RegExp(REGRAS, "g")) ?? []).length
  check("as regras aparecem uma só vez depois da troca de separador", vezes === 1, `${vezes}`)
  check("sem erros de página", erros.length === 0, erros[0] ?? "")
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
  for (const p of ctx.pages()) console.log(`--- diálogo: "${(await p.locator(".marketplace-dialog").innerText({ timeout: 2000 }).catch(() => "(nenhum)")).replace(/\s+/g, " ").slice(-400)}"`)
  for (const p of ctx.pages()) console.log(`--- mostra: "${(await p.locator("body").innerText({ timeout: 2000 }).catch(() => "(fechado)")).replace(/\s+/g, " ").slice(0, 400)}"`)
}
await browser.close().catch(() => {})
srv.fechar()
process.exit(resumo() ? 0 : 1)
