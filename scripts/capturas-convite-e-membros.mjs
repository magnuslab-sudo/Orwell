/**
 * Screenshots of the Orwell community (public room) for 1.4.4: the expanded
 * member column ("+N", more than 50 people) and the invite sheet with the link
 * to Orwell. Desktop 1280x860 and phone 390x844.
 *
 *   npx tsc -b && npm run build -w @enclave/web && node scripts/capturas-convite-e-membros.mjs <out dir> [people]
 *
 * LOCAL ONLY: disposable server, ports 8811 and 8812.
 */
import { chromium } from "playwright"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { ArmazemEmMemoria, Session, Vault } from "@enclave/client-core"
import { criarConta, passarOFicheiroDaConta } from "./conta.mjs"
import { abrirComunidade } from "./separadores.mjs"
import { levantarServidor } from "./servidor-descartavel.mjs"

const OUT = resolve(process.argv[2] ?? "capturas")
const PESSOAS = Number(process.argv[3] ?? 60)
mkdirSync(OUT, { recursive: true })

class CofreEmMemoria {
  bytes = null
  supportsOsProtection = false
  async read() { return this.bytes }
  async write(b) { this.bytes = b }
  async clear() { this.bytes = null }
}

const srv = await levantarServidor({
  frente: 8811,
  servidor: 8812,
  etiqueta: "capturas-convite",
  env: {
    ENCLAVE_SALA_PUBLICA: "on",
    ENCLAVE_PROVA_TRABALHO: "0",
    ENCLAVE_CONTAS_POR_REDE_HORA: "0",
    ENCLAVE_CONTAS_POR_REDE_DIA: "0",
    ENCLAVE_CONTA_NOVA: "desligado",
    ENCLAVE_SALA_COMUM_ENTRADAS_POR_HORA: "0",
  },
})
let browser
let page
try {
  // The crowd: accounts that join the Orwell community and go away (offline).
  const umaPessoa = async (i) => {
    const vault = new Vault(new CofreEmMemoria())
    await vault.create(`frase-de-teste-${i}`)
    const s = new Session(vault, { armazem: new ArmazemEmMemoria() })
    await s.createIdentity(srv.NOME)
    await s.escolherSalaComum(true)
    await s.connect()
    await s.updateProfile({ displayName: `Pessoa ${String(i).padStart(2, "0")}`, donations: [] })
    await new Promise((r) => setTimeout(r, 800))
    s.disconnect()
  }
  for (let i = 0; i < PESSOAS; i += 10) await Promise.all(Array.from({ length: Math.min(10, PESSOAS - i) }, (_, k) => umaPessoa(i + k)))
  console.log("crowd", PESSOAS)

  browser = await chromium.launch({ headless: true })
  for (const [nome, largura, altura, rotulo] of [["Ana", 1280, 860, "desktop-1280"], ["Rita", 390, 844, "telemovel-390"]]) {
    const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: largura, height: altura }, ...(largura < 600 ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) })
    page = await ctx.newPage()
    await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
    await criarConta(page, { nome, servidor: srv.NOME, ficheiro: false })
    await passarOFicheiroDaConta(page, { guardar: false })
    await abrirComunidade(page, "Orwell")
    await page.waitForTimeout(2000)
    // Above 1100 px the column is always there; narrower, the toggle opens it.
    if (!(await page.locator(".member-mais").isVisible())) await page.locator(".members-toggle").first().click({ timeout: 10_000 })
    await page.locator(".member-mais").click({ timeout: 30_000 })
    await page.locator(".member-janela .member-row").first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    await page.screenshot({ path: join(OUT, `${rotulo}-1-membros-expandidos.png`) })
    await page.locator(".members-footer button").click()
    await page.locator(".convidar-orwell").waitFor({ timeout: 10_000 })
    await page.waitForTimeout(800)
    await page.screenshot({ path: join(OUT, `${rotulo}-2-convite-orwell.png`) })
    console.log(rotulo, "link:", await page.locator(".convidar-orwell input").inputValue())
    await ctx.close()
  }
  console.log("ok", OUT)
} catch (erro) {
  console.log("STOP", String(erro?.stack ?? erro))
  await page?.screenshot({ path: join(OUT, "erro.png") }).catch(() => {})
} finally {
  await browser?.close().catch(() => {})
  srv.fechar()
}
