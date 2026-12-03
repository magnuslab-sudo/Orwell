/**
 * Screenshots of the call view and the member column, to compare layouts:
 * a voice call in the Orwell community (public room) and one in a community of
 * one's own, then a text room with its member column. Desktop 1440x900.
 *
 *   npm run build && node scripts/capturas-chamada.mjs <out dir> [web dist]
 *
 * LOCAL ONLY: disposable server, ports 8801 to 8803.
 */
import { chromium } from "playwright"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import * as core from "@enclave/client-core"
import { criarConta, passarOFicheiroDaConta } from "./conta.mjs"
import { abrirComunidade, appAberta, irPara } from "./separadores.mjs"
import { criarCanal, entrarNaVoz } from "./fase7-comum.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const OUT = resolve(process.argv[2] ?? "capturas")
mkdirSync(OUT, { recursive: true })
const dist = process.argv[3] ? resolve(process.argv[3]) : undefined
class CofreEmMemoria {
  bytes = null
  supportsOsProtection = false
  async read() { return this.bytes }
  async write(b) { this.bytes = b }
  async clear() { this.bytes = null }
}
const srv = await levantarServidor({ frente: 8801, servidor: 8802, sfu: 8803, etiqueta: "capturas-chamada", ...(dist ? { dist } : {}), env: { ENCLAVE_SALA_PUBLICA: "on" } })
let browser
let bruno
try {
  const vault = new core.Vault(new CofreEmMemoria())
  await vault.create("frase-de-teste-do-no")
  bruno = new core.Session(vault)
  await bruno.createIdentity(srv.NOME)
  await bruno.escolherSalaComum(true)
  await bruno.connect()
  await bruno.updateProfile({ displayName: "Bruno", donations: [] })
  await new Promise((r) => setTimeout(r, 1500))
  const SALA = `!orwell:${srv.NOME}`
  await bruno.upsertRoom(SALA, { room: "conversa", name: "conversa", kind: "text" }).catch(() => {})
  await bruno.upsertRoom(SALA, { room: "voz", name: "voz", kind: "voice" }).catch(() => {})

  browser = await chromium.launch({ headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] })
  const ctx = await browser.newContext({ locale: "pt-PT", permissions: ["microphone"], viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  await criarConta(page, { nome: "Ana", servidor: srv.NOME, ficheiro: false })
  await passarOFicheiroDaConta(page, { guardar: false })
  await appAberta(page)
  const shot = (n) => page.screenshot({ path: join(OUT, `${n}.png`) })

  // A community of one's own: its text room with the member column, then its voice room in a call.
  await criarCanal(page, "Adega")
  await page.waitForTimeout(2000)
  await page.getByRole("button", { name: "Membros" }).first().click().catch(() => {})
  await page.waitForTimeout(1000)
  await shot("1-comunidade-texto-membros")
  if (await entrarNaVoz(page)) {
    await page.locator(".call-barra").waitFor({ timeout: 60_000 }).catch(() => {})
    await page.waitForTimeout(3000)
    await shot("2-comunidade-voz-em-chamada")
    await page.getByRole("button", { name: "Membros" }).first().click().catch(() => {})
    await page.waitForTimeout(1000)
    await shot("3-comunidade-voz-em-chamada-membros")
  }

  // The Orwell community: a text room with the members, then the voice room.
  await abrirComunidade(page, "Orwell").catch(() => {})
  await irPara(page, "comunidades").catch(() => {})
  const conversa = page.locator(".room-row button.room").filter({ has: page.locator(".room-name", { hasText: /^conversa$/ }) }).first()
  await conversa.click({ timeout: 30_000 }).catch(() => {})
  await page.waitForTimeout(2000)
  await shot("4-orwell-texto")
  const voz = page.locator(".room-row button.room").filter({ has: page.locator(".room-name", { hasText: /^voz$/ }) }).first()
  await voz.click({ timeout: 30_000 }).catch(() => {})
  await page.waitForTimeout(4000)
  await shot("5-orwell-voz-em-chamada")
  console.log("ok", OUT)
} catch (erro) {
  console.log("STOP", String(erro?.message ?? erro))
} finally {
  await browser?.close().catch(() => {})
  bruno?.disconnect()
  srv.fechar()
}
