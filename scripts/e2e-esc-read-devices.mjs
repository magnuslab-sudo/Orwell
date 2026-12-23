/**
 * Esc marks the room as read (1.4.16, F8) across two devices and two accounts, in Chromium.
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-esc-read-devices.mjs
 *
 * Ana (this core, in Node) founds "Olaria" with a second room "Barro", lists it in Explore
 * and stays online. Rui opens an account on device A and joins Olaria from Explore; device B
 * (another browser profile) joins Rui's account with "Juntar um aparelho". Vera (a second
 * account, a third profile) joins Olaria too. Ana writes three messages in "Barro":
 *  - "Barro" turns unread on A, on B and for Vera;
 *  - Esc in A's text box reads it on A;
 *  - 2 devices: B shows "Barro" read within 10 s, with nothing pressed on B;
 *  - 2 accounts: after those 10 s, "Barro" is still unread for Vera.
 *
 * All local and disposable (`servidor-descartavel.mjs`, `ENCLAVE_EXPLORAR=on`), ports 8612 and 8613.
 */
import { join } from "node:path"
import { chromium } from "playwright"
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { FRASE } from "./ambiente.mjs"
import { criarConta } from "./conta.mjs"
import { dentro, verificador } from "./fase7-comum.mjs"
import { abrirJuntarUmAparelho, colarCodigo, confirmarEAbrir } from "./juntar-aparelho.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"
import { temComunidade } from "./separadores.mjs"

const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8612), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8613) }
const CAPTURAS = join(RAIZ, "capturas")
const { check, resumo } = verificador()

class MemoryVaultBackend {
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(predicate, ms = 60_000, step = 250) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await Promise.resolve().then(predicate).catch(() => false)) return true
    await wait(step)
  }
  return false
}

/** Script data (given to `createSpace` and `upsertRoom`), not interface text. */
const OLARIA = "Olaria"
const BARRO = "Barro"

const srv = await levantarServidor({ ...PORTS, etiqueta: "esc-read-devices", env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/?lingua=pt`
const browsers = []
const paginas = []
const erros = []

async function perfil(nome) {
  const browser = await chromium.launch()
  browsers.push(browser)
  const page = await (await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 800 } })).newPage()
  page.on("pageerror", (e) => erros.push(`${nome}: ${e.message}`))
  paginas.push({ nome, page })
  await page.goto(`${APP}&servidor=${srv.NOME}`, { waitUntil: "domcontentloaded" })
  return page
}

const caixa = (page) => page.locator(".chat-composer .composer-line textarea").first()
const salaPorLer = (page) => page.locator(".room-row.unread .room-name", { hasText: BARRO })

async function entrarPeloExplorar(page) {
  await page.getByRole("button", { name: "Explorar comunidades", exact: true }).first().click({ timeout: 10_000 })
  await page.locator(".marketplace-main").first().waitFor({ timeout: 15_000 })
  await page.locator(".explorar-cartao", { has: page.getByRole("heading", { name: OLARIA, exact: true }) }).first().click({ timeout: 30_000 })
  await page.locator(".explorar-folha").getByRole("button", { name: "Entrar", exact: true }).click({ timeout: 10_000 })
  return temComunidade(page, OLARIA, 60_000)
}

/** Olaria open, on its first room ("geral"), so "Barro" is a room this page is not reading. */
async function abrirOlaria(page) {
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click().catch(() => {})
  await page.locator(".sidebar .channel-name", { hasText: OLARIA }).first().click({ timeout: 30_000 })
  await caixa(page).waitFor({ timeout: 30_000 })
}

let ana = null
try {
  // Ana founds Olaria with "Barro", lists it, and stays online to write.
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("frase-passe-de-teste")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await session.createIdentity(srv.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  await session.updateProfile({ displayName: "Ana", donations: [] })
  ana = session
  const canal = moradaDeSala(srv.NOME)
  await session.createSpace(canal, [], OLARIA)
  check("a Ana fundou a Olaria", await until(() => session.founderOf(canal) === identity.address, 30_000))
  await session.upsertRoom(canal, { room: "barro", name: BARRO, category: "", kind: "text", position: 1 })
  check("o servidor tem o Explorar", await until(() => session.explore().available(), 10_000))
  await session.explore().publish(canal, { description: "A comunidade Olaria." })

  // Rui on device A, then device B joins Rui's account.
  const a = await perfil("rui-a")
  await criarConta(a, { nome: "Rui", frase: FRASE, servidor: srv.NOME, canalOficial: false })
  await dentro(a)
  check("A: o Rui entra na Olaria pelo Explorar", await entrarPeloExplorar(a))
  const b = await perfil("rui-b")
  await b.getByRole("heading", { name: "Bem-vindo ao Orwell" }).waitFor({ timeout: 60_000 })
  await b.getByRole("button", { name: "Entrar com outro aparelho" }).click()
  const { folha, link } = await abrirJuntarUmAparelho(a)
  await colarCodigo(b, folha, link)
  await confirmarEAbrir(b, folha, FRASE)
  check("B: o segundo aparelho do Rui entra na conta", await dentro(b).then(() => true, () => false))
  await folha.getByRole("button", { name: "Fechar" }).first().click().catch(() => {})
  check("B: e tem a Olaria", await temComunidade(b, OLARIA, 90_000))

  // Vera, a second account.
  const v = await perfil("vera")
  await criarConta(v, { nome: "Vera", frase: FRASE, servidor: srv.NOME, canalOficial: false })
  await dentro(v)
  check("Vera: entra na Olaria pelo Explorar", await entrarPeloExplorar(v))

  for (const page of [a, b, v]) await abrirOlaria(page)
  for (let i = 0; i < 3; i++) {
    await session.send(canal, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: `Mensagem ${i + 1} no barro.`, room: "barro" })
    await wait(150)
  }
  for (const [nome, page] of [["A", a], ["B", b], ["Vera", v]]) {
    check(`${nome}: "Barro" fica por ler`, await salaPorLer(page).first().waitFor({ timeout: 60_000 }).then(() => true, () => false))
  }

  // Esc in A's text box: the open room only (1.4.17). "Barro" is not open, so it stays unread, here and on B.
  await caixa(a).click()
  await a.keyboard.press("Escape")
  await wait(3_000)
  check(`A: o Esc não dá "Barro" por lido (não é a sala aberta)`, (await salaPorLer(a).count()) === 1)
  check(`B: e "Barro" continua por ler`, (await salaPorLer(b).count()) === 1)

  // Shift+Esc in A's text box: every room of the community.
  await caixa(a).click()
  await a.keyboard.press("Shift+Escape")
  check(`A: o Shift+Esc dá "Barro" por lido`, await salaPorLer(a).first().waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false))
  const inicio = Date.now()
  const noB = await salaPorLer(b).first().waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false)
  check(`2 aparelhos: B mostra "Barro" lido em menos de 10 s, sem tocar em B`, noB, noB ? `${Date.now() - inicio} ms` : "ainda por ler")
  await wait(Math.max(0, 10_000 - (Date.now() - inicio)))
  check(`2 contas: 10 s depois, "Barro" continua por ler para a Vera`, (await salaPorLer(v).count()) === 1)
  await a.screenshot({ path: join(CAPTURAS, "esc-read-devices-a.png") })
  await b.screenshot({ path: join(CAPTURAS, "esc-read-devices-b.png") })
  await v.screenshot({ path: join(CAPTURAS, "esc-read-devices-vera.png") })
  check("nenhum erro de página", erros.length === 0, erros.join(" | ").slice(0, 300))
} catch (erro) {
  const linhas = String(erro?.message ?? erro).split("\n")
  check("o guião chegou ao fim", false, [linhas[0], linhas.find((l) => l.includes("waiting for"))?.replace(/\u001b\[\d+m/g, "").trim()].filter(Boolean).join(" | "))
  for (const { nome, page } of paginas) await page.screenshot({ path: join(CAPTURAS, `esc-read-devices-parou-${nome}.png`) }).catch(() => {})
} finally {
  ana?.disconnect()
  for (const browser of browsers) await browser.close().catch(() => {})
  srv.fechar()
}
process.exit(resumo() ? 0 : 1)
