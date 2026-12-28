/**
 * The account file (.enclave) and the banner that stays (21/11/2026; since
 * 1.4.16 F10a there is no step at sign-up, and the banner waits for the first
 * message).
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-ficheiro-da-conta.mjs
 *
 * Three browsers, through the interface:
 *  1. Chromium at 390 px, touch: a new account opens the app with no file
 *     step and no banner. After its first message the banner shows on the
 *     phone too (1.4.17), and closing its sheet does not take it away.
 *  2. Firefox at 1280 px: no banner until the first message; then "Ainda não
 *     guardaste o ficheiro da conta.". It stays after reloading and after
 *     closing its sheet; it goes when the file is saved, and does not come back.
 *  3. WebKit at 1280 px: the file from step 2 signs in with the password, and
 *     the app opens with no banner.
 *
 * ALL LOCAL AND DISPOSABLE: ports 8722 and 8723. Captures in
 * `.verify-data/prova-ficheiro-da-conta/`.
 */
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, firefox, webkit } from "playwright"
import { criarConta, tenhoOFicheiro } from "./conta.mjs"
import { criarCanal, dentro, dizer, espera, importarFicheiro, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const FRASE = "frase-de-verificacao-2026"
const CAPTURAS = join(RAIZ, ".verify-data/prova-ficheiro-da-conta", new Date().toISOString().replace(/[:.]/g, "-"))
mkdirSync(CAPTURAS, { recursive: true })

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8722, servidor: 8723, sfu: 0, etiqueta: "ficheiro-da-conta" })
const browsers = []
const registo = []
const TELEMOVEL = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

async function abrir(motor, nome, contexto = {}) {
  const b = await motor.launch({ headless: true })
  browsers.push(b)
  // `isMobile` exists only in Chromium and WebKit.
  const extra = motor === firefox ? { viewport: contexto.viewport, hasTouch: contexto.hasTouch } : contexto
  const ctx = await b.newContext({ locale: "pt-PT", acceptDownloads: true, viewport: { width: 1280, height: 860 }, ...extra })
  const page = await ctx.newPage()
  page.on("pageerror", (erro) => registo.push(`${nome} PAGEERROR ${erro.message}`))
  page.on("console", (m) => {
    if (m.type() === "error") registo.push(`${nome} CONSOLA ${m.text().slice(0, 300)}`)
  })
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  return { nome, ctx, page }
}

const titulo = (page) => page.getByRole("heading", { name: "Guarda o ficheiro da conta" })
/*
  The last one: on the phone the banner is in the column of lists and in the
  conversation, and an open conversation covers the list. The one in the list
  comes first in the document and is under the conversation: a tap there lands
  on the conversation's top bar. On a computer only one shows.
*/
const faixa = (page) => page.locator(".faixa-do-ficheiro:visible").filter({ hasText: "Ainda não guardaste o ficheiro da conta." }).last()
const guardar = (page) => page.getByRole("button", { name: "Guardar o ficheiro", exact: true })
const semRolagem = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

/** Reload, type the password if the gate asks, and wait for the app. */
async function recarregar(page) {
  await page.reload({ waitUntil: "domcontentloaded" })
  const campo = page.locator('input[type="password"]').first()
  await campo.or(page.locator(".app")).first().waitFor({ timeout: 60_000 })
  if (await campo.count()) {
    await campo.fill(FRASE)
    await page.keyboard.press("Enter")
  }
  await dentro(page)
}

/** The banner shows within a few seconds of opening, or not at all. */
async function faixaAparece(page, ms = 6_000) {
  return faixa(page)
    .waitFor({ timeout: ms })
    .then(() => true, () => false)
}

let ficheiro = null
try {
  // 1. Chromium at 390 px: since 1.4.16 creating the account opens the app, with no file step. The banner comes after the first message (1.4.17).
  const ana = await abrir(chromium, "chromium-390", TELEMOVEL)
  await criarConta(ana.page, { nome: "Ana", frase: FRASE, servidor: srv.NOME, ficheiro: false })
  check("criar a conta abre a app, sem o passo do ficheiro", await dentro(ana.page).then(() => true, () => false))
  check("e o passo nunca apareceu", (await titulo(ana.page).count()) === 0)
  await ana.page.screenshot({ path: join(CAPTURAS, "1-app-chromium-390.png"), fullPage: true })
  check("a 390 px, a app não traz rolagem horizontal", await semRolagem(ana.page))
  check("no telemóvel, conta nova: sem a faixa antes da primeira mensagem", !(await faixaAparece(ana.page)))
  await criarCanal(ana.page, "Bolso")
  await dizer(ana.page, "a primeira mensagem")
  check("no telemóvel, depois da primeira mensagem, a faixa aparece", await faixaAparece(ana.page, 30_000))
  await ana.page.screenshot({ path: join(CAPTURAS, "1b-faixa-chromium-390.png"), fullPage: true })
  check("a 390 px, com a faixa, a app não traz rolagem horizontal", await semRolagem(ana.page))
  check("a faixa só tem o botão Guardar", (await faixa(ana.page).getByRole("button").count()) === 1)
  await faixa(ana.page).getByRole("button", { name: "Guardar", exact: true }).click()
  await titulo(ana.page).waitFor({ timeout: 15_000 })
  await ana.page.locator(".ficheiro-da-conta-aviso").getByRole("button", { name: "Fechar", exact: true }).click()
  check("no telemóvel, fechar a folha sem guardar não tira a faixa", await faixaAparece(ana.page, 5_000))

  /*
    2. Firefox at 1280 px: no banner until the first message (1.4.16 F10a); then
    it stays after reloading and after closing its sheet, and goes when the file
    is saved. The saved file is the account.
  */
  const bruno = await abrir(firefox, "firefox-1280")
  await criarConta(bruno.page, { nome: "Bruno", frase: FRASE, servidor: srv.NOME, ficheiro: false })
  await dentro(bruno.page)
  check("conta nova: sem a faixa antes da primeira mensagem", !(await faixaAparece(bruno.page)))
  await criarCanal(bruno.page, "Primeira")
  await dizer(bruno.page, "a primeira mensagem")
  check("depois da primeira mensagem, a faixa aparece", await faixaAparece(bruno.page, 30_000))
  await bruno.page.screenshot({ path: join(CAPTURAS, "2-faixa-firefox-1280.png") })
  check('a faixa diz "Ainda não guardaste o ficheiro da conta."', (await faixa(bruno.page).count()) === 1)
  await recarregar(bruno.page)
  check("a faixa fica depois de recarregar", await faixaAparece(bruno.page, 30_000))
  await faixa(bruno.page).getByRole("button", { name: "Guardar", exact: true }).click()
  const folha = bruno.page.locator(".ficheiro-da-conta-aviso")
  check('a folha diz "Precisas dele para entrar na tua conta noutro aparelho."', (await folha.getByText("Precisas dele para entrar na tua conta noutro aparelho.").count()) === 1)
  await folha.getByRole("button", { name: "Fechar", exact: true }).click()
  check("fechar a folha sem guardar não tira a faixa", await faixaAparece(bruno.page, 5_000))
  await faixa(bruno.page).getByRole("button", { name: "Guardar", exact: true }).click()
  await guardar(bruno.page).and(bruno.page.locator(":enabled")).waitFor({ timeout: 30_000 })
  const [descarga] = await Promise.all([bruno.page.waitForEvent("download", { timeout: 30_000 }), folha.getByRole("button", { name: "Guardar o ficheiro", exact: true }).click()])
  ficheiro = join(CAPTURAS, "conta.enclave")
  await descarga.saveAs(ficheiro)
  const texto = readFileSync(ficheiro, "utf8")
  check("o ficheiro guardado é um ficheiro de conta", texto.includes('"format":"enclave-vault"'), descarga.suggestedFilename())
  check("o ficheiro não traz a palavra-passe", !texto.includes(FRASE))
  // L-5 (1.4.20): a download that started is not a saved file. The person says it, and only then the banner goes.
  const pergunta = bruno.page.getByRole("alertdialog", { name: "Já tens o ficheiro?" })
  check("depois da transferência, a app pergunta se o ficheiro lá está", await pergunta.waitFor({ timeout: 15_000 }).then(() => true, () => false))
  await pergunta.getByRole("button", { name: "Cancelar", exact: true }).click()
  check("sem o sim, a faixa fica", await faixaAparece(bruno.page, 5_000))
  await Promise.all([bruno.page.waitForEvent("download", { timeout: 30_000 }), folha.getByRole("button", { name: "Guardar o ficheiro", exact: true }).click()])
  await tenhoOFicheiro(bruno.page)
  check("guardado o ficheiro, a faixa sai", await faixa(bruno.page).waitFor({ state: "detached", timeout: 15_000 }).then(() => true, () => false))
  await recarregar(bruno.page)
  check("e não volta", !(await faixaAparece(bruno.page)))

  // 3. WebKit at 1280 px: the file from step 2 is the account.
  const outro = await abrir(webkit, "webkit-1280")
  await importarFicheiro(outro.page, ficheiro, FRASE)
  check("o ficheiro entra com a palavra-passe, noutro browser", await dentro(outro.page).then(() => true, () => false))
  check("uma conta que entrou pelo ficheiro não vê a faixa", !(await faixaAparece(outro.page)))
  await outro.page.screenshot({ path: join(CAPTURAS, "4-pelo-ficheiro-webkit-1280.png") })
  await espera(500)
} catch (erro) {
  check("o guião correu até ao fim", false, String(erro?.message ?? erro).slice(0, 300))
} finally {
  for (const linhaDoRegisto of registo.slice(-20)) console.log(linhaDoRegisto)
  for (const b of browsers) await b.close().catch(() => {})
  await srv.fechar?.()
  console.log(`\nCapturas: ${CAPTURAS}`)
  process.exitCode = resumo() ? 0 : 1
}
