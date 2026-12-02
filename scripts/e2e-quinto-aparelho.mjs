/**
 * The fifth device and device names (1.4.0, decision 1, D3, D7), through
 * the interface, in Chromium at phone width.
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-quinto-aparelho.mjs
 *
 *  1. Ana's account has four devices (Node core sessions: a Mac and three
 *     iPhones, with names in the account state).
 *  2. Chromium at 390 px, touch, imports Ana's account file: the gate says
 *     "Esta conta tem 4 aparelhos", names the device that signs out, and lets
 *     the person choose another of the four. The person picks the second
 *     iPhone; the app opens; the Mac sees that iPhone out of the manifest.
 *  3. Settings › Devices in the browser: four devices by name, with their last
 *     use, in the three themes (escuro, claro, aurora), with no horizontal
 *     scroll at 390 px. "Mudar o nome" renames the Mac, and the Mac reads the
 *     new name from the account state.
 *
 * ALL LOCAL AND DISPOSABLE: ports 8870 and 8871. Captures in
 * `.verify-data/prova-quinto-aparelho/`.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import * as core from "@enclave/client-core"
import { toBase64 } from "@enclave/protocol"
import { chromium } from "playwright"
import { dentro, espera, importarFicheiro, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const FRASE = "frase-de-verificacao-2026"
const CAPTURAS = join(RAIZ, ".verify-data/prova-quinto-aparelho", new Date().toISOString().replace(/[:.]/g, "-"))
mkdirSync(CAPTURAS, { recursive: true })

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8870, servidor: 8871, sfu: 0, etiqueta: "quinto-aparelho" })
const sessoes = []
const registo = []
let browser = null
let paginaAberta = null

class CofreEmMemoria {
  bytes = null
  supportsOsProtection = false
  async read() {
    return this.bytes
  }
  async write(bytes) {
    this.bytes = bytes
  }
  async clear() {
    this.bytes = null
  }
}

async function ate(predicado, ms = 60_000, passo = 250) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await Promise.resolve().then(predicado).catch(() => false)) return true
    await espera(passo)
  }
  return false
}

function fase(session, nome, ms = 30_000) {
  return new Promise((resolve, reject) => {
    const prazo = setTimeout(() => reject(new Error(`pairing never reached ${nome}`)), ms)
    const desligar = session.on("pair", (evento) => {
      if (evento.fase === nome) {
        clearTimeout(prazo)
        desligar()
        resolve(evento)
      } else if (evento.fase === "falhou") {
        clearTimeout(prazo)
        desligar()
        reject(new Error(`pairing failed: ${evento.razao}`))
      }
    })
  })
}

async function emparelhar(anfitriao) {
  const vault = new core.Vault(new CofreEmMemoria())
  await vault.create("frase-do-telemovel")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria(), descricaoDoAparelho: { tipo: "iphone", cliente: "Safari" } })
  sessoes.push(session)
  const sas = Promise.all([fase(anfitriao, "sas"), fase(session, "sas")])
  const { link } = await anfitriao.emparelharComoAnfitriao()
  session.emparelharComoConvidado(link)
  await sas
  const certificado = fase(session, "certificado")
  const concluido = fase(anfitriao, "concluido", 60_000)
  await session.confirmarSas()
  await anfitriao.confirmarSas()
  await certificado
  session.loadIdentity()
  await session.connect()
  session.concluirEmparelhamento()
  await concluido
  return session
}

const semRolagem = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
const chaveDe = (session) => toBase64(session.identity.deviceSigningPublicKey)

async function abrirAparelhos(page) {
  await page.keyboard.press("Escape").catch(() => {})
  // At phone width the settings live under the "Tu" tab.
  const tu = page.getByRole("button", { name: "Tu", exact: true })
  if (await tu.isVisible().catch(() => false)) await tu.click()
  await page.getByRole("button", { name: "Configurações" }).first().click()
  await page.getByRole("button", { name: "Conta e segurança", exact: true }).click()
  await page.getByRole("button", { name: /^Aparelhos/ }).click()
  await page.locator(".aparelhos-lista li").nth(3).waitFor({ timeout: 30_000 })
}

async function comTema(page, tema) {
  await page.evaluate((t) => {
    const prefs = JSON.parse(localStorage.getItem("enclave.prefs") ?? "{}")
    localStorage.setItem("enclave.prefs", JSON.stringify({ ...prefs, tema: t }))
  }, tema)
  await page.reload({ waitUntil: "domcontentloaded" })
  const campo = page.locator('input[type="password"]').first()
  await campo.or(page.locator(".app")).first().waitFor({ timeout: 60_000 })
  if (await campo.count()) {
    await campo.fill(FRASE)
    await page.keyboard.press("Enter")
  }
  await dentro(page)
}

try {
  // 1. Four devices on the core: the Mac and three iPhones.
  const vault = new core.Vault(new CofreEmMemoria())
  await vault.create(FRASE)
  const mac = new core.Session(vault, { armazem: new core.ArmazemEmMemoria(), descricaoDoAparelho: { tipo: "mac", cliente: "Orwell app" } })
  sessoes.push(mac)
  await mac.createIdentity(srv.NOME)
  await mac.connect()
  await mac.updateProfile({ displayName: "Ana", donations: [] })
  const iphones = []
  for (let i = 0; i < 3; i++) iphones.push(await emparelhar(mac))
  check("a conta da Ana tem quatro aparelhos", await ate(async () => ((await mac.aparelhosDaConta()) ?? []).length === 4))
  check(
    "o Mac conhece os quatro nomes",
    await ate(() => Object.keys(mac.preferencias()).filter((chave) => chave.startsWith("aparelho.")).length >= 4, 90_000),
  )
  await mac.flush()
  const ficheiro = join(CAPTURAS, "conta.enclave")
  writeFileSync(ficheiro, await vault.exportVault())

  // 2. Chromium at 390 px imports the file into the full account.
  browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  paginaAberta = page
  page.on("pageerror", (erro) => registo.push(`PAGEERROR ${erro.message}`))
  page.on("console", (m) => m.type() === "error" && registo.push(`CONSOLA ${m.text().slice(0, 300)}`))
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  await importarFicheiro(page, ficheiro, FRASE)
  const titulo = page.getByRole("heading", { name: "Esta conta tem 4 aparelhos" })
  check('o portão diz "Esta conta tem 4 aparelhos"', await titulo.waitFor({ timeout: 60_000 }).then(() => true, () => false))
  const frase = (await page.locator(".quem-sai-frase").first().textContent()) ?? ""
  check("a frase nomeia o aparelho que sai e quando foi usado", /sai da conta\./.test(frase) && /Usado hoje|usado hoje/.test(frase), frase)
  await page.screenshot({ path: join(CAPTURAS, "1-conta-cheia-390.png"), fullPage: true })
  check("a 390 px, o portão não traz rolagem horizontal", await semRolagem(page))
  await page.getByRole("button", { name: "Escolher outro aparelho" }).click()
  const opcoes = page.locator(".quem-sai-opcao")
  check("a escolha mostra os quatro aparelhos", (await opcoes.count()) === 4)
  await page.screenshot({ path: join(CAPTURAS, "2-escolher-390.png"), fullPage: true })
  check("a 390 px, a lista não traz rolagem horizontal", await semRolagem(page))
  // The second iPhone, by its key: the list follows the manifest order.
  const sai = chaveDe(iphones[1])
  await page.locator(`.quem-sai-opcao input[value="${sai}"]`).check()
  await page.getByRole("button", { name: "Escolher este aparelho" }).click()
  await page.getByRole("button", { name: "Tirar o aparelho e continuar" }).click()
  check("a app abre depois da escolha", await dentro(page).then(() => true, () => false))
  const depois = ((await mac.aparelhosDaConta()) ?? []).map((aparelho) => aparelho.deviceKey)
  check("o iPhone escolhido saiu da conta, e são quatro", !depois.includes(sai) && depois.length === 4, depois.length)
  check("os outros iPhones ficaram", depois.includes(chaveDe(iphones[0])) && depois.includes(chaveDe(iphones[2])))
  // The browser device joins the account channel: the Mac's tree has its leaf, and no leaf of the iPhone that left.
  const doBrowser = depois.find((chave) => chave !== chaveDe(mac) && !iphones.some((iphone) => chaveDe(iphone) === chave))
  const folhasDaConta = () => {
    const grupo = mac.groupFor(mac.canalDaConta)
    return grupo ? core.folhasDaArvore(grupo.state.ratchetTree).map((folha) => folha.aparelho) : []
  }
  check("o iPhone que saiu sai do canal da conta", await ate(() => !folhasDaConta().includes(sai), 120_000), folhasDaConta().length)
  check("o browser entra no canal da conta", await ate(() => folhasDaConta().includes(doBrowser), 120_000), folhasDaConta().length)

  // 3. Settings › Devices, in the three themes.
  for (const tema of ["escuro", "claro", "aurora"]) {
    await comTema(page, tema)
    await abrirAparelhos(page)
    const texto = (await page.locator(".aparelhos-lista").textContent()) ?? ""
    check(`${tema}: a lista nomeia o Mac e os iPhones`, texto.includes("Mac · Orwell app") && texto.includes("iPhone · Safari"), texto.slice(0, 120))
    check(`${tema}: a lista diz quando cada um foi usado`, texto.includes("Usado hoje"))
    check(`${tema}: a 390 px, sem rolagem horizontal`, await semRolagem(page))
    await page.screenshot({ path: join(CAPTURAS, `3-aparelhos-${tema}-390.png`), fullPage: true })
  }
  // The Mac is the first line (the list goes by the date each device joined).
  await page.locator(".aparelhos-lista li").first().getByRole("button", { name: "Mudar o nome" }).click()
  await page.getByLabel("Nome", { exact: true }).fill("Portátil da Ana")
  await page.getByRole("button", { name: "Guardar", exact: true }).click()
  check("o nome novo aparece na lista", await page.locator(".aparelhos-lista").getByText("Portátil da Ana").first().waitFor({ timeout: 30_000 }).then(() => true, () => false))
  await page.screenshot({ path: join(CAPTURAS, "4-renomeado-390.png"), fullPage: true })
  check(
    "o Mac lê o nome novo no estado da conta",
    await ate(async () => ((await mac.aparelhosDaConta()) ?? []).some((aparelho) => aparelho.esteAparelho && aparelho.nome === "Portátil da Ana"), 180_000),
  )
  check("sem erros de página", registo.filter((linha) => linha.startsWith("PAGEERROR")).length === 0)
} catch (erro) {
  check("o guião correu até ao fim", false, String(erro?.message ?? erro).slice(0, 300))
  await paginaAberta?.screenshot({ path: join(CAPTURAS, "falha.png"), fullPage: true }).catch(() => {})
  const botoes = await paginaAberta?.getByRole("button").evaluateAll((todos) => todos.map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim()).slice(0, 60)).catch(() => [])
  console.log("botões:", JSON.stringify(botoes))
} finally {
  for (const linha of registo.slice(-20)) console.log(linha)
  for (const session of sessoes) session.disconnect()
  await browser?.close().catch(() => {})
  await srv.fechar?.()
  console.log(`\nCapturas: ${CAPTURAS}`)
  process.exitCode = resumo() ? 0 : 1
}
