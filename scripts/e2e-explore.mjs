/**
 * Explore in real browsers (1.4.11): join a public community from its listing, with nobody online.
 *   npm run build
 *   node scripts/e2e-explore.mjs                      (chromium, webkit, firefox when installed)
 *   E2E_MOTORES=webkit node scripts/e2e-explore.mjs   (some of them)
 *
 * Ana (this core, in Node) founds a community, lists it in Explore with a description, and
 * goes offline. Then, in each engine, ONE AT A TIME, a FRESH browser profile:
 *  1. creates an account, opens Explore (the rail at 1280 px), finds the listing, opens it
 *     and presses Join: it is a member at once (the community is in its list).
 *  2. Layout of the Explore screen at 1280, 390 and 320 px: no horizontal page scroll and no
 *     element of the screen wider than the window.
 *  3. Phone (390 px): the Explore tab, and the switch Explore | Marketplace goes both ways.
 *  4. Chromium only, two real tabs of the same profile: tab B waits, takes over, and its
 *     Explore shows the listing as already joined ("Abrir").
 * At the end Ana comes back and counts the members: herself and one per engine.
 *
 * Local by construction (`servidor-descartavel.mjs`, with `ENCLAVE_EXPLORAR=on`), ports 8818
 * and 8819 (`E2E_PORTA_DA_FRENTE`, `E2E_PORTA_DO_SERVIDOR`). Screenshots in `capturas/explore-*`.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, firefox, webkit } from "playwright"
import * as core from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { FRASE } from "./ambiente.mjs"
import { criarConta } from "./conta.mjs"
import { verificador } from "./fase7-comum.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"
import { temComunidade } from "./separadores.mjs"

const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8818), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8819) }
const MOTORES = (process.env.E2E_MOTORES ?? "chromium,webkit,firefox").split(",").map((m) => m.trim()).filter(Boolean)
const TIPOS = { chromium, webkit, firefox }
const CAPTURAS = join(RAIZ, "capturas")
mkdirSync(CAPTURAS, { recursive: true })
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

/** Script data (given to `createSpace` and `publish`), not interface text. */
const NOME = "Olaria"
const DESCRICAO = "Barro, rodas e fornos a lenha."
const NOMES_DAS_CONTAS = { chromium: "Rui", webkit: "Sara", firefox: "Tiago" }

const srv = await levantarServidor({ ...PORTS, etiqueta: "explore", env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/`
let ana = null

/** Every element of the Explore screen fits the window, and the page does not scroll sideways. */
async function cabeNoEcra(page) {
  return page.evaluate(() => {
    const largura = document.documentElement.clientWidth
    const ecra = document.querySelector(".marketplace-main")
    const largos = ecra
      ? [...ecra.querySelectorAll("*")]
          .map((el) => ({ el, caixa: el.getBoundingClientRect() }))
          .filter(({ caixa }) => caixa.width > 0 && (caixa.right > largura + 1 || caixa.left < -1))
          .map(({ el, caixa }) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} ${Math.round(caixa.left)}..${Math.round(caixa.right)}`)
      : ["no .marketplace-main"]
    return { largura, rolagem: document.documentElement.scrollWidth, largos: largos.slice(0, 5) }
  })
}

const cartao = (page) => page.locator(".explorar-cartao", { has: page.getByRole("heading", { name: NOME, exact: true }) }).first()

/** Explore at the current width: the rail button on a computer, the tab on a phone. */
async function abrirExplorar(page) {
  const telemovel = (await page.locator(".app.telemovel").count()) > 0
  if (telemovel) await page.locator(".separadores").getByRole("button", { name: "Explorar", exact: true }).click({ timeout: 10_000 })
  else await page.getByRole("button", { name: "Explorar", exact: true }).first().click({ timeout: 10_000 })
  await page.locator(".marketplace-main").first().waitFor({ timeout: 15_000 })
}

try {
  // ------------------------------------------------------------ Ana lists and leaves
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("frase-passe-de-teste")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await session.createIdentity(srv.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  await session.updateProfile({ displayName: "Ana", donations: [] })
  ana = { session, address: identity.address }
  const canal = moradaDeSala(srv.NOME)
  await session.createSpace(canal, [], NOME)
  check("a Ana fundou a comunidade", await until(() => session.founderOf(canal) === ana.address, 30_000))
  check("o servidor tem o Explorar", await until(() => session.explore().available(), 10_000))
  await session.explore().publish(canal, { description: DESCRICAO })
  const { listings } = await session.explore().index()
  check("a comunidade está no índice do Explorar", listings.some((l) => l.canal === canal && l.descricao === DESCRICAO))
  await wait(1_500)
  session.disconnect()

  // ------------------------------------------------------------ each engine, one at a time
  const correram = []
  for (const motor of MOTORES) {
    console.log(`\n=== ${motor} ===`)
    let browser
    try {
      browser = await TIPOS[motor].launch()
    } catch (erro) {
      console.log(`${motor}: não abre (${String(erro?.message ?? erro).split("\n")[0]}); fica de fora`)
      continue
    }
    correram.push(motor)
    try {
      const contexto = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      await contexto.addInitScript(() => {
        try {
          if (!localStorage.getItem("enclave.lingua")) localStorage.setItem("enclave.lingua", "pt")
        } catch {}
      })
      const page = await contexto.newPage()
      const erros = []
      page.on("pageerror", (e) => erros.push(e.message))
      const consola = []
      page.on("console", (m) => consola.push(`${m.type()} ${m.text()}`))
      await page.goto(APP, { waitUntil: "domcontentloaded" })
      await criarConta(page, { nome: NOMES_DAS_CONTAS[motor], servidor: srv.NOME, canalOficial: false })
      await page.getByRole("button", { name: "Configurações", exact: true }).first().waitFor({ timeout: 90_000 })

      // 1. Explore, the listing, Join.
      await page.getByRole("button", { name: "Explorar", exact: true }).first().waitFor({ timeout: 30_000 })
      await abrirExplorar(page)
      const visto = await cartao(page).waitFor({ timeout: 30_000 }).then(() => true, () => false)
      check(`${motor}: o Explorar mostra a comunidade da Ana`, visto)
      check(`${motor}: com a descrição`, (await cartao(page).locator(".explorar-descricao").innerText().catch(() => "")) === DESCRICAO)
      await page.screenshot({ path: join(CAPTURAS, `explore-${motor}-1280.png`) })
      await cartao(page).click()
      const folha = page.locator(".explorar-folha")
      await folha.getByRole("button", { name: "Entrar", exact: true }).click({ timeout: 10_000 })
      const antes = Date.now()
      const membro = await temComunidade(page, NOME, 60_000)
      check(`${motor}: é membro logo, com a Ana offline (${Date.now() - antes} ms)`, membro)
      if (!membro) {
        console.log(`  ${motor}, o que a folha diz: ${(await folha.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`)
        for (const linha of consola.filter((l) => /^(error|warning)/.test(l)).slice(-12)) console.log(`  ${motor} consola: ${linha.slice(0, 300)}`)
        await page.screenshot({ path: join(CAPTURAS, `explore-${motor}-sem-entrar.png`) })
      }

      // 2. Layout at 1280, 390 and 320.
      for (const largura of [1280, 390, 320]) {
        await page.setViewportSize({ width: largura, height: largura === 1280 ? 800 : 844 })
        await wait(400)
        await abrirExplorar(page)
        await cartao(page).waitFor({ timeout: 30_000 }).catch(() => {})
        const medida = await cabeNoEcra(page)
        check(
          `${motor} ${largura}px: nada mais largo do que o ecrã`,
          medida.rolagem <= medida.largura && medida.largos.length === 0,
          `scrollWidth ${medida.rolagem}, janela ${medida.largura}; ${medida.largos.join("; ")}`,
        )
        await page.screenshot({ path: join(CAPTURAS, `explore-${motor}-${largura}.png`), fullPage: true })

        // 3. The phone switch, both ways (390 only).
        if (largura === 390) {
          const troca = page.locator(".troca-explorar")
          check(`${motor} 390px: a troca Explorar | Marketplace está no ecrã`, await troca.isVisible().catch(() => false))
          await troca.getByRole("tab", { name: "Marketplace", exact: true }).click({ timeout: 10_000 })
          const noMarketplace = await until(async () => (await page.locator(".troca-explorar [role=tab][aria-selected=true]").innerText()) === "Marketplace", 10_000)
          check(`${motor} 390px: a troca leva ao Marketplace`, noMarketplace && (await page.locator(".explorar-cartao").count()) === 0)
          await page.locator(".troca-explorar").getByRole("tab", { name: "Explorar", exact: true }).click({ timeout: 10_000 })
          check(`${motor} 390px: e volta ao Explorar`, await cartao(page).waitFor({ timeout: 15_000 }).then(() => true, () => false))
        }
      }
      check(`${motor}: nenhum erro na página`, erros.length === 0, erros.slice(0, 3).join(" | "))

      // 4. Two real tabs (Chromium).
      if (motor === "chromium") {
        await page.setViewportSize({ width: 1280, height: 800 })
        const b = await contexto.newPage()
        await b.goto(APP, { waitUntil: "domcontentloaded" })
        check("chromium, dois separadores: o B espera", await b.getByText("Já tens o Orwell aberto noutro separador.").first().waitFor({ timeout: 30_000 }).then(() => true, () => false))
        await b.getByRole("button", { name: "Usar este separador", exact: true }).click({ timeout: 10_000 })
        const campo = b.locator('.gate-card input[type="password"]').first()
        const app = b.getByRole("button", { name: "Configurações", exact: true }).first()
        await campo.or(app).first().waitFor({ timeout: 60_000 })
        if (await campo.isVisible().catch(() => false)) {
          await campo.fill(FRASE)
          await b.getByRole("button", { name: "Entrar", exact: true }).click()
        }
        await app.waitFor({ timeout: 90_000 })
        await abrirExplorar(b)
        await cartao(b).click({ timeout: 30_000 })
        check("chromium, dois separadores: no B a comunidade já é minha (Abrir)", await b.locator(".explorar-folha").getByRole("button", { name: "Abrir", exact: true }).waitFor({ timeout: 15_000 }).then(() => true, () => false))
        check("chromium, dois separadores: o A deu a vez", await page.getByText("Já tens o Orwell aberto noutro separador.").first().waitFor({ timeout: 15_000 }).then(() => true, () => false))
        await b.close()
      }
      await contexto.close()
    } finally {
      await browser.close()
    }
  }
  console.log(`\nmotores que correram: ${correram.join(", ")}; de fora: ${MOTORES.filter((m) => !correram.includes(m)).join(", ") || "nenhum"}`)

  // ------------------------------------------------------------ Ana comes back
  await session.connect().catch(() => {})
  check(`a Ana, ao voltar, conta ${1 + correram.length} membros`, await until(() => session.membersOf(canal).length >= 1 + correram.length, 60_000), String(session.membersOf(canal).length))
} finally {
  ana?.session.disconnect()
  await srv.fechar()
}

process.exit(resumo() ? 0 : 1)
