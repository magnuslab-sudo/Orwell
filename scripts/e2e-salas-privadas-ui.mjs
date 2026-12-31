/**
 * Private rooms in the interface (1.4.0), Chromium, two accounts.
 *
 *   npm run build && node scripts/e2e-salas-privadas-ui.mjs
 *
 * Ana founds the channel and invites Bruno. Via the interface:
 *  1. Ana creates the room "Equipa" turning on the "Private room" switch (off by
 *     default: a new room is open, Discord parity): it shows with a lock in her
 *     sidebar, and Bruno does not see it.
 *  2. Ana writes in it (the group is made at the first message).
 *  3. Room menu, "Acesso": Ana ticks Bruno and saves. Bruno sees "Equipa" with a lock
 *     and reads Ana's line.
 *  4. Room menu, "Abrir a todos": the confirmation says the history becomes visible to
 *     everyone; Ana confirms. Bruno still reads the line, and the room is no longer
 *     marked private.
 *  7. Room menu, "Eliminar sala" (1.4.22): a private room with Bruno inside, and one of two
 *     rooms of a private category. It goes from both sidebars, its lines are in no other
 *     room, and the other room of the category stays.
 *  5. The Access sheet in three themes (dark, light, aurora), at 1280 and 390 px, with
 *     reduced motion: screenshots and no horizontal scroll.
 *
 * All local and throwaway, ports 8771 to 8772. Screenshots in
 * `.verify-data/prova-salas-privadas-ui/`.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"
import { criarConta } from "./conta.mjs"
import { aceitarConvite, convidar } from "./convite.mjs"
import { abrirCanal, aceitarAmizade, contasDoServidor, criarCanal, dentro, dizer, ouviu, pedirAmizade, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const FRASE = "frase-de-verificacao-2026"
const CANAL = "privadas"
const SALA = "Equipa"
const CAPTURAS = join(RAIZ, ".verify-data/prova-salas-privadas-ui", new Date().toISOString().replace(/[:.]/g, "-"))
mkdirSync(CAPTURAS, { recursive: true })

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8771, servidor: 8772, sfu: 0, etiqueta: "salas-privadas-ui" })
const registo = []
let browser = null

async function abrir(nome) {
  browser ??= await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  page.on("pageerror", (erro) => registo.push(`${nome} PAGEERROR ${erro.message}`))
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  return { nome, ctx, page }
}

const linhaDa = (page, nome) => page.locator(".room-row").filter({ has: page.locator(".room-name", { hasText: new RegExp(`^${nome}$`) }) }).first()

async function semRolagem(page, rotulo) {
  const rola = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(`${rotulo}: sem rolagem horizontal`, !rola)
}

/**
 * Whether the line shows, loading older messages when the window does not hold it: lines
 * that arrive as reports (a room's history copied on opening, the history a member brings
 * to a newcomer) carry their original time and land before the window, as any late report.
 */
async function ler(page, frase, ms = 60_000) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if ((await ouviu(page, frase, 3_000)) >= 0) return true
    const antigas = page.getByRole("button", { name: "Carregar mais antigas" }).first()
    if (await antigas.isVisible().catch(() => false)) await antigas.click().catch(() => {})
  }
  return false
}

/** The Access sheet as a person sees it (1.4.22): it was in place, and nobody could read it. */
function folhaArrumada(folha) {
  return folha.evaluate((el) => {
    const dentro = (r, f) => r.left >= f.left - 0.5 && r.right <= f.right + 0.5 && r.top >= f.top - 0.5 && r.bottom <= f.bottom + 0.5
    const caixas = [...el.querySelectorAll("fieldset label")].every((label) => {
      const caixa = label.querySelector("input").getBoundingClientRect()
      const nome = label.querySelector("span").getBoundingClientRect()
      const quadro = label.closest("fieldset").getBoundingClientRect()
      return nome.left >= caixa.right && nome.top < caixa.bottom && nome.bottom > caixa.top && dentro(caixa, quadro) && dentro(nome, quadro) && getComputedStyle(label).textTransform === "none"
    })
    const linhas = [...el.querySelectorAll("fieldset li")]
    return caixas && linhas.length > 0 && linhas.every((li) => getComputedStyle(li).listStyleType === "none" && dentro(li.getBoundingClientRect(), li.closest("fieldset").getBoundingClientRect()))
  })
}

async function menuDaSala(page, nome) {
  await linhaDa(page, nome).click({ button: "right" })
  const menu = page.locator(".context-menu").first()
  await menu.waitFor({ timeout: 10_000 })
  return menu
}

try {
  const ana = await abrir("ana")
  await criarConta(ana.page, { nome: "Ana", frase: FRASE, servidor: srv.NOME })
  await dentro(ana.page)
  const bruno = await abrir("bruno")
  await criarConta(bruno.page, { nome: "Bruno", frase: FRASE, servidor: srv.NOME })
  await dentro(bruno.page)
  const [enderecoAna, enderecoBruno] = contasDoServidor(srv.base)
  await pedirAmizade(bruno.page, enderecoAna)
  check("a Ana aceita a amizade do Bruno", (await aceitarAmizade(ana.page)) >= 0)
  await criarCanal(ana.page, CANAL)
  check("a Ana convida o Bruno", await convidar(ana.page, CANAL, enderecoBruno))
  check("o Bruno entra no canal", await aceitarConvite(bruno.page, CANAL, { espera: 60_000 }))

  // 1. A private room, from the "New room" sheet.
  await abrirCanal(ana.page, CANAL)
  await ana.page.locator(".room-row button.room-new").first().click()
  const interruptor = ana.page.getByRole("switch", { name: "Sala privada" })
  await interruptor.waitFor({ timeout: 10_000 })
  check("o interruptor começa desligado: uma sala nova é aberta (D2, paridade com o Discord)", (await interruptor.getAttribute("aria-checked")) === "false")
  await interruptor.click()
  await ana.page.screenshot({ path: join(CAPTURAS, "1-nova-sala-privada.png") })
  await ana.page.getByPlaceholder("Anúncios").fill(SALA)
  await ana.page.getByRole("button", { name: "Criar", exact: true }).click()
  await linhaDa(ana.page, SALA).waitFor({ timeout: 30_000 })
  check("a sala aparece com o cadeado na barra da Ana", await linhaDa(ana.page, SALA).getByRole("img", { name: "Sala privada" }).isVisible())

  // 2. The first message makes the group.
  await linhaDa(ana.page, SALA).locator("button.room").first().click()
  await dizer(ana.page, "primeira linha da equipa")
  check("a Ana lê a sua linha na sala privada", (await ouviu(ana.page, "primeira linha da equipa", 30_000)) >= 0)
  await abrirCanal(bruno.page, CANAL)
  await bruno.page.waitForTimeout(3_000)
  check("o Bruno não vê a sala privada", !(await linhaDa(bruno.page, SALA).isVisible().catch(() => false)))

  // 3. Access: Ana gives it to Bruno.
  await abrirCanal(ana.page, CANAL)
  const menu = await menuDaSala(ana.page, SALA)
  await menu.getByRole("menuitem", { name: "Acesso" }).click()
  const folha = ana.page.getByRole("dialog").first()
  await folha.waitFor({ timeout: 10_000 })
  check("a folha de acesso mostra fundador e administradores como acesso fixo", (await folha.innerText()).toLowerCase().includes("tem sempre acesso"))
  await folha.locator("label.checkbox").filter({ hasText: "Bruno" }).locator("input").check()

  // 5 (while the sheet is open). Three themes, two widths, reduced motion.
  for (const tema of ["escuro", "claro", "aurora"]) {
    await ana.page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), tema)
    await ana.page.waitForTimeout(200)
    await ana.page.screenshot({ path: join(CAPTURAS, `3-acesso-${tema}-1280.png`) })
    await ana.page.setViewportSize({ width: 390, height: 844 })
    await ana.page.waitForTimeout(300)
    await ana.page.screenshot({ path: join(CAPTURAS, `3-acesso-${tema}-390.png`) })
    await semRolagem(ana.page, `a folha de acesso, tema ${tema}, a 390 px`)
    check(`the Access sheet, ${tema}, 390 px: each name beside its box, no bullets, all inside the frames`, await folhaArrumada(folha))
    await ana.page.setViewportSize({ width: 1280, height: 860 })
  }
  await ana.page.evaluate(() => document.documentElement.removeAttribute("data-theme"))
  await folha.getByRole("button", { name: "Guardar" }).click()
  await folha.waitFor({ state: "detached", timeout: 30_000 })
  await abrirCanal(bruno.page, CANAL)
  check("o Bruno passa a ver a sala, com o cadeado", await linhaDa(bruno.page, SALA).waitFor({ timeout: 60_000 }).then(() => true, () => false))
  check("o cadeado aparece na barra do Bruno", await linhaDa(bruno.page, SALA).getByRole("img", { name: "Sala privada" }).isVisible().catch(() => false))
  await linhaDa(bruno.page, SALA).locator("button.room").first().click()
  // The line was written before Bruno had access: the seater sends the room's whole history again.
  check("o Bruno lê a linha da Ana", await ler(bruno.page, "primeira linha da equipa"))

  // 4. Open to everyone, with the confirmation.
  const menu2 = await menuDaSala(ana.page, SALA)
  await menu2.getByRole("menuitem", { name: "Abrir a todos" }).click()
  const confirmar = ana.page.getByRole("dialog").first()
  await confirmar.waitFor({ timeout: 10_000 })
  check("a confirmação diz que a história fica visível a todos", (await confirmar.innerText()).includes("ficam visíveis a todos os membros"))
  await ana.page.screenshot({ path: join(CAPTURAS, "4-abrir-a-todos.png") })
  await confirmar.getByRole("button", { name: "Confirmar" }).click()
  await confirmar.waitFor({ state: "detached", timeout: 60_000 })
  check(
    "na Ana, a sala fica sem cadeado",
    await (async () => {
      for (let i = 0; i < 60; i++) {
        const linha = linhaDa(ana.page, SALA)
        if ((await linha.isVisible().catch(() => false)) && !(await linha.getByRole("img", { name: "Sala privada" }).isVisible().catch(() => false))) return true
        await ana.page.waitForTimeout(500)
      }
      return false
    })(),
  )
  await abrirCanal(bruno.page, CANAL)
  await linhaDa(bruno.page, SALA).waitFor({ timeout: 60_000 }).catch(() => {})
  await linhaDa(bruno.page, SALA).locator("button.room").first().click().catch(() => {})
  check("o Bruno lê a linha antiga na sala aberta", await ler(bruno.page, "primeira linha da equipa"))
  await bruno.page.screenshot({ path: join(CAPTURAS, "5-bruno-sala-aberta.png") })

  // 6. "Make private" on a category (D6): an open room in "Staff", a line in it, then the category
  //    menu, the confirmation, and the room leaves Bruno's sidebar and gets a lock on Ana's.
  await abrirCanal(ana.page, CANAL)
  await ana.page.locator(".room-row button.room-new").first().click()
  await ana.page.getByRole("switch", { name: "Sala privada" }).waitFor({ timeout: 10_000 })
  await ana.page.getByPlaceholder("Anúncios").fill("staff-geral")
  await ana.page.getByPlaceholder("Deixa vazio para não agrupar").fill("Staff")
  await ana.page.getByRole("button", { name: "Criar", exact: true }).click()
  await linhaDa(ana.page, "staff-geral").waitFor({ timeout: 30_000 })
  await linhaDa(ana.page, "staff-geral").locator("button.room").first().click()
  await dizer(ana.page, "linha antiga do staff")
  await abrirCanal(bruno.page, CANAL)
  check("o Bruno vê a sala aberta da categoria", await linhaDa(bruno.page, "staff-geral").waitFor({ timeout: 60_000 }).then(() => true, () => false))
  await abrirCanal(ana.page, CANAL)
  await ana.page.locator(".category-name", { hasText: /^Staff$/ }).first().click({ button: "right" })
  const menuCat = ana.page.locator(".context-menu").first()
  await menuCat.waitFor({ timeout: 10_000 })
  await menuCat.getByRole("menuitem", { name: "Tornar privada" }).click()
  const confirmarCat = ana.page.getByRole("dialog").first()
  await confirmarCat.waitFor({ timeout: 10_000 })
  check("a confirmação diz que as mensagens antigas vão com as salas", (await confirmarCat.innerText()).includes("As mensagens antigas vão com as salas"))
  await ana.page.screenshot({ path: join(CAPTURAS, "6-tornar-privada.png") })
  await confirmarCat.getByRole("button", { name: "Confirmar" }).click()
  await confirmarCat.waitFor({ state: "detached", timeout: 60_000 })
  check(
    "na Ana, a sala da categoria fica com o cadeado",
    await (async () => {
      for (let i = 0; i < 60; i++) {
        if (await linhaDa(ana.page, "staff-geral").getByRole("img", { name: "Sala privada" }).isVisible().catch(() => false)) return true
        await ana.page.waitForTimeout(500)
      }
      return false
    })(),
  )
  await linhaDa(ana.page, "staff-geral").locator("button.room").first().click()
  check("a Ana lê a linha antiga na sala que ficou privada", await ler(ana.page, "linha antiga do staff"))
  check(
    "o Bruno deixa de ver a sala da categoria",
    await (async () => {
      for (let i = 0; i < 60; i++) {
        if (!(await linhaDa(bruno.page, "staff-geral").isVisible().catch(() => false))) return true
        await bruno.page.waitForTimeout(500)
      }
      return false
    })(),
  )

  // 7. Delete a private room from its menu (1.4.22). "Cofre" is alone in its group, with Bruno reading it.
  const some = async (page, nome, ms = 30_000) => linhaDa(page, nome).waitFor({ state: "detached", timeout: ms }).then(() => true, () => false)
  /** How many times a message the script wrote is on the screen. */
  const lines = (page, text) => page.getByText(text, { exact: true }).count()
  const criarPrivada = async (nome, categoria) => {
    await abrirCanal(ana.page, CANAL)
    await ana.page.locator(".room-row button.room-new").first().click()
    const privada = ana.page.getByRole("switch", { name: "Sala privada" })
    await privada.waitFor({ timeout: 10_000 })
    if ((await privada.getAttribute("aria-checked")) !== "true") await privada.click()
    await ana.page.getByPlaceholder("Anúncios").fill(nome)
    if (categoria) await ana.page.getByPlaceholder("Deixa vazio para não agrupar").fill(categoria)
    await ana.page.getByRole("button", { name: "Criar", exact: true }).click()
    await linhaDa(ana.page, nome).waitFor({ timeout: 30_000 })
    await linhaDa(ana.page, nome).locator("button.room").first().click()
  }
  const eliminar = async (nome) => {
    const menuDela = await menuDaSala(ana.page, nome)
    await menuDela.getByRole("menuitem", { name: "Eliminar sala" }).click()
    const pergunta = ana.page.getByRole("alertdialog").first()
    await pergunta.waitFor({ timeout: 10_000 })
    check(`${nome}: the question says the messages go too`, (await pergunta.innerText()).includes("A sala e as mensagens dela desaparecem para todos"))
    await ana.page.screenshot({ path: join(CAPTURAS, `7-eliminar-${nome}.png`) })
    await pergunta.getByRole("button", { name: "Eliminar sala" }).click()
  }
  await criarPrivada("cofre")
  await dizer(ana.page, "linha de cofre")
  await ouviu(ana.page, "linha de cofre", 30_000)
  await (await menuDaSala(ana.page, "cofre")).getByRole("menuitem", { name: "Acesso" }).click()
  const acesso = ana.page.getByRole("dialog").first()
  await acesso.locator("label.checkbox").filter({ hasText: "Bruno" }).locator("input").check()
  await acesso.getByRole("button", { name: "Guardar" }).click()
  await acesso.waitFor({ state: "detached", timeout: 30_000 })
  await linhaDa(bruno.page, "cofre").waitFor({ timeout: 60_000 })
  await linhaDa(bruno.page, "cofre").locator("button.room").first().click()
  check("Bruno reads the private room", await ler(bruno.page, "linha de cofre"))
  await eliminar("cofre")
  check("the room leaves Ana's sidebar", await some(ana.page, "cofre"))
  check("the room leaves Bruno's sidebar while he reads it", await some(bruno.page, "cofre", 60_000))
  await bruno.page.waitForTimeout(1_000)
  await ana.page.screenshot({ path: join(CAPTURAS, "7-ana-depois.png") })
  // Before anyone moves: the conversation in front closes with its room.
  for (const quem of [ana, bruno]) check(`${quem.nome}: the open conversation closed with the room`, (await lines(quem.page, "linha de cofre")) === 0)
  await bruno.page.screenshot({ path: join(CAPTURAS, "7-bruno-depois.png") })
  for (const quem of [ana, bruno]) {
    await abrirCanal(quem.page, CANAL)
    check(`${quem.nome}: its line is not in the community`, (await lines(quem.page, "linha de cofre")) === 0)
  }

  // One of two rooms of a private category: the other stays, with its lines.
  await criarPrivada("staff-dois", "Staff")
  await dizer(ana.page, "linha de staff-dois")
  await ouviu(ana.page, "linha de staff-dois", 30_000)
  await eliminar("staff-dois")
  check("one room of the private category goes", await some(ana.page, "staff-dois"))
  check("the other room of the category stays, with its lock", await linhaDa(ana.page, "staff-geral").getByRole("img", { name: "Sala privada" }).isVisible())
  await linhaDa(ana.page, "staff-geral").locator("button.room").first().click()
  check("and it keeps its lines", await ler(ana.page, "linha antiga do staff"))
  check("the deleted room's line is not in it", (await lines(ana.page, "linha de staff-dois")) === 0)
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n").slice(0, 3).join(" | "))
  for (const pagina of browser?.contexts().flatMap((c) => c.pages()) ?? []) {
    await pagina.screenshot({ path: join(CAPTURAS, `falha-${Date.now()}.png`) }).catch(() => {})
  }
}

for (const linha of registo) console.log("  ", linha)
check("sem erros de página", registo.filter((linha) => linha.includes("PAGEERROR")).length === 0)
await browser?.close().catch(() => {})
srv.fechar()
process.exit(resumo() ? 0 : 1)
