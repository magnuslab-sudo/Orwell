/**
 * The icon of a community in Explore (1.4.18), in real browsers.
 *
 *   npm run build
 *   node scripts/e2e-explore-icon.mjs                     (chromium and webkit)
 *   E2E_MOTORES=chromium node scripts/e2e-explore-icon.mjs
 *
 * In each engine, two fresh profiles on a local server with Explore on (1280x800):
 *  1. the owner founds a community with NO icon and makes it public: the visitor's Explore
 *     card draws the letter (this is a listing as 1.4.17 and before published every one);
 *  2. the owner sets an icon in Properties: with no other action, the visitor's card draws an
 *     image the browser decoded, and no letter;
 *  3. the owner sets another icon: the visitor's card draws another image;
 *  4. the owner's own card draws an image too, and the owner reloads twice (the next starts):
 *     the listing is still public, still has its icon, and the second start publishes nothing.
 * The visitor reads the icon as a `data:` URL the core checked, so the page's
 * `img-src 'self' data: blob:` allows it. Local by construction (`servidor-descartavel.mjs`),
 * ports 8861 and 8862. Screenshots in `capturas/explore-icon-*` (`E2E_CAPTURAS` names another folder).
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { deflateSync } from "node:zlib"
import { chromium, webkit } from "playwright"
import { FRASE } from "./ambiente.mjs"
import { criarConta } from "./conta.mjs"
import { verificador } from "./fase7-comum.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"

const MOTORES = (process.env.E2E_MOTORES ?? "chromium,webkit").split(",").map((m) => m.trim()).filter(Boolean)
const TIPOS = { chromium, webkit }
const CAPTURAS = process.env.E2E_CAPTURAS ?? join(RAIZ, "capturas")
mkdirSync(CAPTURAS, { recursive: true })
const { check, resumo } = verificador()
/** One community per engine: the server is the same for all of them, and so is Explore. */
let NOME = "Forno"

/** A 64x64 PNG of one colour, made here: two colours, two icons. */
function png(r, g, b) {
  const crc = (dados) => {
    let c = ~0
    for (const byte of dados) {
      c ^= byte
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return ~c >>> 0
  }
  const bloco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados])
    const fim = Buffer.alloc(4)
    fim.writeUInt32BE(crc(corpo))
    const inicio = Buffer.alloc(4)
    inicio.writeUInt32BE(dados.length)
    return Buffer.concat([inicio, corpo, fim])
  }
  const cabeca = Buffer.alloc(13)
  cabeca.writeUInt32BE(64, 0)
  cabeca.writeUInt32BE(64, 4)
  cabeca.set([8, 2, 0, 0, 0], 8)
  const linha = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 64 }, () => [r, g, b]).flat())])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloco("IHDR", cabeca), bloco("IDAT", deflateSync(Buffer.concat(Array.from({ length: 64 }, () => linha)))), bloco("IEND", Buffer.alloc(0))])
}
const VERMELHO = png(200, 30, 30)
const AZUL = png(30, 60, 200)

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function contexto(browser) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await c.addInitScript(() => {
    try {
      if (!localStorage.getItem("enclave.lingua")) localStorage.setItem("enclave.lingua", "pt")
    } catch {}
  })
  return c
}

async function abrirExplorar(page) {
  // Away and back: the screen reads the index again when it opens.
  await page.locator(".rail").getByRole("button", { name: "Comunidades", exact: true }).first().click({ timeout: 10_000 })
  await page.getByRole("button", { name: "Explorar comunidades", exact: true }).first().click({ timeout: 10_000 })
  await page.locator(".marketplace-main").first().waitFor({ timeout: 15_000 })
}

const cartao = (page) => page.locator(".marketplace-grid .explorar-cartao", { has: page.getByRole("heading", { name: NOME, exact: true }) }).first()

/** What the card draws: the image (its src, whether the browser decoded it, its centre pixel) or the letter. */
async function desenho(page) {
  await cartao(page).waitFor({ timeout: 30_000 })
  return cartao(page).evaluate((el) => {
    const img = el.querySelector(".room-icon img")
    let cor = null
    if (img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0) {
      const tela = document.createElement("canvas")
      tela.width = tela.height = 1
      const c = tela.getContext("2d")
      c.drawImage(img, img.naturalWidth / 2, img.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
      cor = [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }
    return { src: img?.getAttribute("src") ?? null, decodificada: cor !== null, cor, letra: el.querySelector(".explorar-inicial") !== null }
  })
}

/** Reads the visitor's card until `serve` says yes, reopening Explore each time. */
async function ate(page, serve, prazoMs = 60_000) {
  const fim = Date.now() + prazoMs
  let visto = null
  while (Date.now() < fim) {
    await abrirExplorar(page)
    visto = await desenho(page).catch(() => null)
    if (visto && serve(visto)) return visto
    await wait(1_500)
  }
  return visto
}

async function propriedadesDe(page) {
  await page.locator(".rail").getByRole("button", { name: "Comunidades", exact: true }).first().click({ timeout: 10_000 })
  await page.locator(".channel-row").filter({ hasText: NOME }).first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "Propriedades" }).click({ timeout: 10_000 })
  const dialogo = page.getByRole("dialog", { name: "Propriedades da comunidade" })
  await dialogo.waitFor({ timeout: 10_000 })
  return dialogo
}

async function porIcone(page, bytes, nome) {
  const dialogo = await propriedadesDe(page)
  await dialogo.locator('input[type="file"]').first().setInputFiles({ name: nome, mimeType: "image/png", buffer: bytes })
  // The crop frame, where this engine has one: keep the image as it is framed.
  const moldura = page.getByRole("dialog", { name: "Enquadrar o ícone" })
  if (await moldura.waitFor({ timeout: 4_000 }).then(() => true, () => false)) {
    await moldura.getByRole("button", { name: "Guardar", exact: true }).click({ timeout: 10_000 })
    await moldura.waitFor({ state: "detached", timeout: 15_000 }).catch(() => {})
  }
  await wait(500)
  await dialogo.getByRole("button", { name: "Guardar", exact: true }).first().click({ timeout: 10_000 })
  await dialogo.waitFor({ state: "detached", timeout: 30_000 }).catch(() => {})
}

const vermelha = (cor) => cor !== null && cor[0] > 120 && cor[2] < 110
const azul = (cor) => cor !== null && cor[2] > 120 && cor[0] < 110

const srv = await levantarServidor({ frente: 8861, servidor: 8862, etiqueta: "explore-icon", contasAntigas: false, env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/`
try {
  for (const motor of MOTORES) {
    console.log(`\n=== ${motor} ===`)
    NOME = `Forno ${motor}`
    const browser = await TIPOS[motor].launch()
    try {
      const erros = []
      const publicacoes = []
      const dono = await (await contexto(browser)).newPage()
      dono.on("pageerror", (e) => erros.push(`owner: ${e.message}`))
      dono.on("request", (pedido) => pedido.url().includes("/_enclave/explorar/publicar") && publicacoes.push(Date.now()))
      await dono.goto(APP, { waitUntil: "domcontentloaded" })
      await criarConta(dono, { nome: `Dono${motor.slice(0, 3)}`, servidor: srv.NOME, canalOficial: false, ficheiro: false })
      await dono.getByRole("button", { name: "Configurações", exact: true }).first().waitFor({ timeout: 90_000 })

      // 1. A community with no icon, made public: the listing has no icon, as every listing before 1.4.18.
      await dono.getByRole("button", { name: "Criar comunidade" }).first().click({ timeout: 10_000 })
      await dono.locator("form.prompt input").first().fill(NOME)
      await dono.locator("form.prompt button.primary").first().click()
      await dono.locator(".channel-row").filter({ hasText: NOME }).first().waitFor({ timeout: 30_000 })
      await wait(1_000)
      let propriedades = await propriedadesDe(dono)
      await propriedades.getByRole("tab", { name: "Convites", exact: true }).click({ timeout: 10_000 })
      await propriedades.getByRole("switch", { name: "Mostrar esta comunidade no Explorar" }).click({ timeout: 15_000 })
      const antes = propriedades.getByRole("dialog", { name: "Antes de tornares esta comunidade pública" })
      await antes.getByRole("checkbox", { name: "Percebo, e esta comunidade não tem conteúdo sexual." }).check({ timeout: 5_000 })
      await antes.getByRole("button", { name: "Tornar pública", exact: true }).click()
      check(`${motor}: the community is public`, await propriedades.getByText(/^Pública no Explorar desde /).waitFor({ timeout: 30_000 }).then(() => true, () => false))
      await dono.keyboard.press("Escape")
      await propriedades.waitFor({ state: "detached", timeout: 5_000 }).catch(() => {})

      const visitante = await (await contexto(browser)).newPage()
      visitante.on("pageerror", (e) => erros.push(`visitor: ${e.message}`))
      const recusas = []
      visitante.on("console", (m) => /Content Security Policy|Refused to load/i.test(m.text()) && recusas.push(m.text()))
      await visitante.goto(APP, { waitUntil: "domcontentloaded" })
      await criarConta(visitante, { nome: `Vis${motor.slice(0, 3)}`, servidor: srv.NOME, canalOficial: false, ficheiro: false })
      await visitante.getByRole("button", { name: "Configurações", exact: true }).first().waitFor({ timeout: 90_000 })
      const semIcone = await ate(visitante, (v) => v.letra, 30_000)
      check(`${motor}: with no icon in the community, the visitor's card draws the letter`, semIcone?.letra === true && semIcone.src === null, JSON.stringify(semIcone))

      // 2. The owner sets an icon. Nothing else: the app publishes the listing again by itself.
      const antesDoIcone = publicacoes.length
      await porIcone(dono, VERMELHO, "vermelho.png")
      const comIcone = await ate(visitante, (v) => v.decodificada && vermelha(v.cor))
      check(`${motor}: after the owner sets an icon, the visitor's card draws it (decoded, red, no letter)`, comIcone?.decodificada === true && vermelha(comIcone.cor) && !comIcone.letra, JSON.stringify({ ...comIcone, src: comIcone?.src?.slice(0, 32) }))
      check(`${motor}: the visitor's image is a data URL (allowed by img-src)`, comIcone?.src?.startsWith("data:image/") === true, comIcone?.src?.slice(0, 32))
      await visitante.screenshot({ path: join(CAPTURAS, `explore-icon-${motor}-1.png`) })

      // 3. Another icon: the card changes.
      await porIcone(dono, AZUL, "azul.png")
      const outro = await ate(visitante, (v) => v.decodificada && azul(v.cor))
      check(`${motor}: after the owner changes the icon, the visitor's card draws the new one (blue)`, outro?.decodificada === true && azul(outro.cor) && outro.src !== comIcone?.src, JSON.stringify({ ...outro, src: outro?.src?.slice(0, 32) }))
      await visitante.screenshot({ path: join(CAPTURAS, `explore-icon-${motor}-2.png`) })
      await wait(3_000)
      // Counted only where the engine shows this page the core's requests (the first publish was seen).
      const contaPedidos = antesDoIcone > 0
      if (contaPedidos) check(`${motor}: one publish per icon change, no more`, publicacoes.length - antesDoIcone === 2, String(publicacoes.length - antesDoIcone))
      else console.log(`  ..  ${motor}: the core's requests are not visible to the page here; the publishes are not counted`)

      // 4. The owner's own card, and the next start: still public, the same icon, nothing published again.
      await abrirExplorar(dono)
      const doDono = await desenho(dono)
      check(`${motor}: the owner's own card draws the icon`, doDono.decodificada && azul(doDono.cor) && !doDono.letra, JSON.stringify({ ...doDono, src: doDono.src?.slice(0, 32) }))
      /** The owner's next start: the page again, the password when the session is not kept, then the app. */
      const recomecar = async () => {
        await dono.reload({ waitUntil: "domcontentloaded" })
        const campo = dono.locator('.gate-card input[type="password"]').first()
        const app = dono.getByRole("button", { name: "Configurações", exact: true }).first()
        await campo.or(app).first().waitFor({ timeout: 60_000 })
        if (await campo.isVisible().catch(() => false)) {
          await campo.fill(FRASE)
          await dono.getByRole("button", { name: "Entrar", exact: true }).click()
        }
        await app.waitFor({ timeout: 90_000 })
        await wait(8_000)
      }
      const antesDeRecarregar = publicacoes.length
      await recomecar()
      // The first start after a change may publish once more: the device then holds the icon by its
      // stored reference, not by the image it had in memory. The start after that publishes nothing.
      const noPrimeiro = publicacoes.length - antesDeRecarregar
      await recomecar()
      const noSegundo = publicacoes.length - antesDeRecarregar - noPrimeiro
      propriedades = await propriedadesDe(dono)
      await propriedades.getByRole("tab", { name: "Convites", exact: true }).click({ timeout: 10_000 })
      check(`${motor}: after the owner's next start the community is still public`, await propriedades.getByText(/^Pública no Explorar desde /).waitFor({ timeout: 30_000 }).then(() => true, () => false))
      await dono.keyboard.press("Escape")
      const depois = await ate(visitante, (v) => v.decodificada, 20_000)
      check(`${motor}: and the visitor's card still draws the icon (blue)`, depois?.decodificada === true && azul(depois.cor), JSON.stringify({ ...depois, src: depois?.src?.slice(0, 32) }))
      if (contaPedidos) check(`${motor}: the first start after the change publishes once at most, the second nothing`, noPrimeiro <= 1 && noSegundo === 0, JSON.stringify({ noPrimeiro, noSegundo }))
      check(`${motor}: nothing refused by the content security policy`, recusas.length === 0, recusas.slice(0, 2).join(" | "))
      check(`${motor}: no page error`, erros.length === 0, erros.slice(0, 2).join(" | "))
    } finally {
      await browser.close()
    }
  }
} finally {
  await srv.fechar()
}
process.exit(resumo() ? 0 : 1)
