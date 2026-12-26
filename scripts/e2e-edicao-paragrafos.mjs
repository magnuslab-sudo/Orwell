/**
 * Editing a message keeps its paragraphs, for the editor and for the other
 * member (26/12/2026), in two browsers with the real app.
 *
 *   npm run build && node scripts/e2e-edicao-paragrafos.mjs
 *   MOTORES=chromium,webkit node scripts/e2e-edicao-paragrafos.mjs
 *
 * Bruno (the first engine) creates a community and invites Ana (the second
 * engine). Bruno says one line, then edits it in place with arrow up: the box
 * opens in the line with the text, Shift+Enter makes new lines, Enter saves.
 * Both see the edited message with its paragraphs and the edited mark. Then
 * the box at phone width (390 px). The finger rule (Enter makes a new line)
 * is proved in `EditarMensagem.paragrafos.test.tsx`. Captures go to `.verify-data/edicao-paragrafos/`.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, firefox, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { aceitarConvite, convidar } from "./convite.mjs"
import { abrirCanal, aceitarAmizade, contasDoServidor, criarCanal, dentro, dizer, ouviu, pedirAmizade, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const CAPTURAS = join(RAIZ, ".verify-data/edicao-paragrafos")
mkdirSync(CAPTURAS, { recursive: true })
const motores = { chromium, firefox, webkit }
const [primeiro, segundo] = (process.env.MOTORES ?? "chromium,firefox").split(",")
const porta = Number(process.env.PORTA ?? 8794)
const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: porta, servidor: porta + 1, etiqueta: "edicao-paragrafos" })
const browsers = []

async function abrir(motor, opcoes = {}) {
  const browser = await motor.launch({ headless: true })
  browsers.push(browser)
  const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 }, ...opcoes })
  const page = await ctx.newPage()
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  return page
}

/** The text of a line, as drawn: the paragraph of its body. */
const paragrafoDe = (page, pedaco) => page.locator(".message").filter({ hasText: pedaco }).first().locator(".message-body p").first()
const caixaDeEdicao = (page) => page.getByLabel("O que querias ter dito")

const ESPERADO = "Ordem do dia\n\nprimeiro ponto\nsegundo ponto"

try {
  const bruno = await abrir(motores[primeiro])
  await criarConta(bruno, { nome: "Bruno", servidor: srv.NOME })
  await dentro(bruno)
  const ana = await abrir(motores[segundo])
  await criarConta(ana, { nome: "Ana", servidor: srv.NOME })
  await dentro(ana)
  const [enderecoBruno] = contasDoServidor(srv.base)
  await pedirAmizade(ana, enderecoBruno)
  await aceitarAmizade(bruno)
  await criarCanal(bruno, "celeiro")
  check("o convite sai", await convidar(bruno, "celeiro", contasDoServidor(srv.base).find((a) => a !== enderecoBruno)))
  check("a Ana entra na comunidade", await aceitarConvite(ana, "celeiro", { espera: 60_000 }))
  // Accepting leaves Ana in the conversation where the invite landed: open the community.
  await abrirCanal(ana, "celeiro")

  await dizer(bruno, "Ordem do dia")
  check(`${segundo}: a Ana ouve a linha`, (await ouviu(ana, "Ordem do dia")) >= 0)

  // Arrow up in the empty box: the edit opens in the line, not in a dialog.
  const composer = bruno.locator("form.chat-composer textarea").first()
  await composer.click()
  await bruno.keyboard.press("ArrowUp")
  const caixa = caixaDeEdicao(bruno)
  await caixa.waitFor({ timeout: 10_000 })
  check(`${primeiro}: a edição abre na linha, sem diálogo`, (await bruno.locator(".message .message-edicao").count()) === 1 && (await bruno.getByRole("dialog").count()) === 0)
  check(`${primeiro}: a caixa abre com o texto`, (await caixa.inputValue()) === "Ordem do dia")
  check(`${primeiro}: a dica diz Esc e Enter`, (await bruno.locator(".message-edicao-dica").innerText()).replace(/\s+/g, " ").trim() === "Esc para cancelar · Enter para guardar")
  // Real keys: Shift+Enter makes the new lines, Enter saves.
  await caixa.press("End")
  await caixa.press("Shift+Enter")
  await caixa.press("Shift+Enter")
  await caixa.pressSequentially("primeiro ponto")
  await caixa.press("Shift+Enter")
  await caixa.pressSequentially("segundo ponto")
  check(`${primeiro}: Shift+Enter não guarda e faz linhas`, (await caixa.inputValue()) === ESPERADO)
  await bruno.screenshot({ path: join(CAPTURAS, `a-editar-${primeiro}-1280.png`) })
  await caixa.press("Enter")
  await caixa.waitFor({ state: "detached", timeout: 10_000 })
  check(`${primeiro}: Enter guarda e o foco volta à caixa de escrita`, await composer.evaluate((el) => el === document.activeElement))

  await bruno.locator(".message-editada").first().waitFor({ timeout: 30_000 })
  check(`${primeiro}: o autor vê os parágrafos`, (await paragrafoDe(bruno, "segundo ponto").innerText()) === ESPERADO, JSON.stringify(await paragrafoDe(bruno, "segundo ponto").innerText().catch(() => "")))
  check(`${segundo}: a Ana vê a edição`, (await ouviu(ana, "segundo ponto")) >= 0)
  check(`${segundo}: a Ana vê os parágrafos`, (await paragrafoDe(ana, "segundo ponto").innerText()) === ESPERADO, JSON.stringify(await paragrafoDe(ana, "segundo ponto").innerText().catch(() => "")))
  check(`${segundo}: a Ana vê a marca de editada`, (await ana.locator(".message").filter({ hasText: "segundo ponto" }).locator(".message-editada").count()) === 1)
  const alturas = await paragrafoDe(ana, "segundo ponto").evaluate((p) => {
    const linha = parseFloat(getComputedStyle(p).lineHeight)
    return { altura: p.getBoundingClientRect().height, linha }
  })
  check(`${segundo}: o parágrafo ocupa quatro linhas`, alturas.altura >= alturas.linha * 3.5, JSON.stringify(alturas))
  await bruno.screenshot({ path: join(CAPTURAS, `editada-${primeiro}-1280.png`) })
  await ana.screenshot({ path: join(CAPTURAS, `editada-${segundo}-1280.png`) })

  // Esc cancels and sends nothing.
  await composer.click()
  await bruno.keyboard.press("ArrowUp")
  await caixa.waitFor({ timeout: 10_000 })
  check(`${primeiro}: a caixa reabre com os parágrafos`, (await caixa.inputValue()) === ESPERADO)
  await caixa.pressSequentially(" não")
  await caixa.press("Escape")
  await caixa.waitFor({ state: "detached", timeout: 10_000 })
  check(`${primeiro}: Esc cancela`, (await paragrafoDe(bruno, "segundo ponto").innerText()) === ESPERADO)

  // The message menu opens the same box, with the focus in it.
  await bruno.locator(".message").filter({ hasText: "segundo ponto" }).first().click({ button: "right" })
  await bruno.locator(".context-menu").getByRole("menuitem", { name: "Editar" }).click()
  await caixa.waitFor({ timeout: 10_000 })
  await bruno.waitForTimeout(300)
  check(`${primeiro}: o menu abre a caixa na linha, com o foco nela`, await caixa.evaluate((el) => el === document.activeElement))
  await caixa.press("Escape")
  await caixa.waitFor({ state: "detached", timeout: 10_000 })

  // Phone width: the box fits the line, the words under it cancel and save.
  await bruno.setViewportSize({ width: 390, height: 844 })
  await composer.click()
  await bruno.keyboard.press("ArrowUp")
  await caixa.waitFor({ timeout: 10_000 })
  await bruno.screenshot({ path: join(CAPTURAS, `a-editar-${primeiro}-390.png`) })
  const caixaNoEcra = await caixa.boundingBox()
  check(`${primeiro} 390 px: a caixa cabe no ecrã`, caixaNoEcra !== null && caixaNoEcra.x >= 0 && caixaNoEcra.x + caixaNoEcra.width <= 390, JSON.stringify(caixaNoEcra))
  const larguraDaPagina = await bruno.evaluate(() => document.documentElement.scrollWidth)
  check(`${primeiro} 390 px: sem deslocamento horizontal`, larguraDaPagina <= 390, String(larguraDaPagina))
  await bruno.locator(".message-edicao").getByRole("button", { name: "cancelar" }).click()
  await caixa.waitFor({ state: "detached", timeout: 10_000 })
  check(`${primeiro} 390 px: "cancelar" fecha a caixa`, (await paragrafoDe(bruno, "segundo ponto").innerText()) === ESPERADO)
  check("o guião chegou ao fim", true)
} catch (erro) {
  for (const [indice, b] of browsers.entries()) for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: join(CAPTURAS, `falha-${indice}.png`) }).catch(() => {})
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
}
for (const b of browsers) await b.close().catch(() => {})
srv.fechar()
process.exit(resumo() ? 0 : 1)
