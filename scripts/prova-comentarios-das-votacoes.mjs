/**
 * Polls only in polls rooms, and a comment thread under each poll (12/2026). Live.
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/prova-comentarios-das-votacoes.mjs [etiqueta]
 *   TELEMOVEL=chromium ...          (the phone engine; default webkit)
 *
 * Ana (founder, Chromium, 1280 px, mouse) organises and moderates. Bruno is on a
 * phone (390 x 844, touch), in WebKit or Chromium. Through the interface:
 *  1. the channel menu has no "Votações" entry; "Nova sala" makes a polls room;
 *  2. Ana creates a poll there; it reaches Bruno;
 *  3. Bruno taps "Comentar": a sheet; he writes a comment;
 *  4. Ana sees "1 comentário" and opens the thread in place; she replies to Bruno;
 *     the reply reaches Bruno's open sheet live;
 *  5. Ana deletes Bruno's comment as a moderator: Bruno's sheet shows the line
 *     without its text; Bruno has no delete button on Ana's reply;
 *  6. two real tabs: Ana opens tab B of the same browser, takes it over ("Usar este
 *     separador"), finds the thread there, and a comment from tab B reaches Bruno;
 *  7. no page errors anywhere.
 *
 * ALL LOCAL AND DISPOSABLE: ports 8958 and 8959. Captures in
 * `.verify-data/prova-comentarios-das-votacoes/<etiqueta>-<engine>-<date>/`.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { aceitarConvite, convidar } from "./convite.mjs"
import { abrirCanal, aceitarAmizade, ate, contasDoServidor, criarCanal, dentro, espera, pedirAmizade, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"
import { mostrarLista, noTelemovel, profundidade, voltarAConversa } from "./separadores.mjs"

const ETIQUETA = process.argv[2] ?? "prova"
const MOTOR = process.env.TELEMOVEL === "chromium" ? "chromium" : "webkit"
const FRASE = "frase-de-verificacao-2026"
const CANAL = "lagar"
const SALA = "votos"
const PERGUNTA = "Jantar na sexta?"
const COMENTARIO = "Eu levo a sobremesa."
const RESPOSTA = "Óptimo, eu levo o vinho."
const DO_SEPARADOR_B = "Escrito no separador B."
const ESPERA_SEPARADOR = "Já tens o Orwell aberto noutro separador."
const CAPTURAS = join(RAIZ, ".verify-data/prova-comentarios-das-votacoes", `${ETIQUETA}-${MOTOR}-${new Date().toISOString().replace(/[:.]/g, "-")}`)
mkdirSync(CAPTURAS, { recursive: true })

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8958, servidor: 8959, sfu: 0, etiqueta: "comentarios-das-votacoes" })
const browsers = []
const abertos = []
const registo = []

function vigiar(page, nome) {
  page.on("pageerror", (erro) => registo.push(`${nome} PAGEERROR ${erro.message}`))
}

async function abrir(motor, nome, contexto = {}) {
  const b = await motor.launch({ headless: true })
  browsers.push(b)
  const ctx = await b.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 }, ...contexto })
  const page = await ctx.newPage()
  vigiar(page, nome)
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  const aparelho = { nome, browser: b, ctx, page }
  abertos.push(aparelho)
  return aparelho
}

const retratar = (page, nome) => page.screenshot({ path: join(CAPTURAS, `${nome}.png`) }).catch(() => {})
const linhaDaSala = (page, nome) => page.locator(".room-row", { has: page.locator(`.room-name:text-is("${nome}")`) }).first()
const linhaDoCanal = (page) => page.locator(".channel-row", { has: page.locator(".channel-name", { hasText: CANAL }) }).first()
const visivel = (locator) => locator.first().isVisible().catch(() => false)

/** On a phone, shows the room tree, runs `fazer`, and goes back to the conversation if one was open. */
async function naGaveta(page, fazer) {
  const telemovel = await noTelemovel(page)
  const naConversa = telemovel && (await profundidade(page)) > 0
  if (telemovel) await mostrarLista(page)
  await espera(400)
  try {
    return await fazer()
  } finally {
    if (naConversa) await voltarAConversa(page)
  }
}

try {
  const ana = await abrir(chromium, "ana")
  await criarConta(ana.page, { nome: "Ana", frase: FRASE, servidor: srv.NOME })
  await dentro(ana.page)
  const bruno = await abrir(MOTOR === "chromium" ? chromium : webkit, "bruno", { hasTouch: true })
  await criarConta(bruno.page, { nome: "Bruno", frase: FRASE, servidor: srv.NOME })
  await dentro(bruno.page)
  const [enderecoAna, enderecoBruno] = contasDoServidor(srv.base)
  await pedirAmizade(bruno.page, enderecoAna)
  check("a Ana aceita a amizade do Bruno", (await aceitarAmizade(ana.page)) >= 0)
  await criarCanal(ana.page, CANAL)
  check("o Bruno entra", (await convidar(ana.page, CANAL, enderecoBruno)) && (await aceitarConvite(bruno.page, CANAL, { espera: 60_000 })))
  for (const p of [ana, bruno]) await abrirCanal(p.page, CANAL)
  await bruno.page.setViewportSize({ width: 390, height: 844 })
  await espera(500)

  // 1. No "Votações" in the channel menu; "Nova sala" makes the polls room.
  await linhaDoCanal(ana.page).click({ button: "right" })
  const menu = ana.page.locator(".context-menu")
  await menu.first().waitFor({ timeout: 10_000 })
  check("o menu do canal não tem «Votações»", (await menu.getByRole("menuitem", { name: "Votações" }).count()) === 0)
  await retratar(ana.page, "1-ana-menu-do-canal")
  await menu.getByRole("menuitem", { name: "Nova sala" }).click()
  await ana.page.locator(".sheet input").first().fill(SALA)
  await ana.page.locator(".kind-choice").getByRole("button", { name: "Votações", exact: true }).click()
  await ana.page.locator(".sheet-actions button.primary").first().click()
  await linhaDaSala(ana.page, SALA).waitFor({ timeout: 30_000 })
  check("a sala de votações está na árvore", await visivel(linhaDaSala(ana.page, SALA)))

  // 2. A poll in it.
  await linhaDaSala(ana.page, SALA).locator("button.room").click()
  await ana.page.getByRole("button", { name: "Nova votação" }).click()
  await ana.page.locator('.sheet input[placeholder="O que queres perguntar?"]').fill(PERGUNTA)
  const campos = ana.page.locator('.sheet input[placeholder="Resposta"]')
  await campos.nth(0).fill("Sim")
  await campos.nth(1).fill("Não")
  await ana.page.locator(".sheet-actions button.primary").first().click()
  check("a votação aparece na Ana", (await ate(() => visivel(ana.page.getByRole("heading", { name: PERGUNTA })), 30_000)) >= 0)
  check("a sala chega ao Bruno (telemóvel)", (await ate(() => naGaveta(bruno.page, () => visivel(linhaDaSala(bruno.page, SALA))), 60_000, 1000)) >= 0)
  await naGaveta(bruno.page, () => linhaDaSala(bruno.page, SALA).locator("button.room").click())
  check("o Bruno vê a votação", (await ate(() => visivel(bruno.page.getByRole("heading", { name: PERGUNTA })), 60_000)) >= 0)

  // 3. Bruno comments, in a sheet.
  await bruno.page.getByRole("button", { name: "Comentar" }).first().click()
  const folha = bruno.page.getByRole("dialog", { name: new RegExp(`^Coment.rios: ${PERGUNTA}`) })
  check("no telemóvel, os comentários abrem numa folha", (await ate(() => visivel(folha), 10_000)) >= 0)
  await retratar(bruno.page, "3-bruno-folha-vazia-390")
  await folha.getByPlaceholder("Escreve um comentário").fill(COMENTARIO)
  await folha.getByRole("button", { name: "Enviar" }).click()
  check("o comentário do Bruno aparece na folha", (await ate(() => visivel(folha.getByText(COMENTARIO)), 30_000)) >= 0)
  const largura = await bruno.page.evaluate(() => document.documentElement.scrollWidth)
  check("a folha cabe nos 390 px (sem deslizar para o lado)", largura <= 390, `${largura}`)
  await retratar(bruno.page, "3-bruno-comentou-390")

  // 4. Ana sees the count, opens the thread in place, and replies.
  const botaoAna = ana.page.getByRole("button", { name: "1 comentário" })
  check("a Ana vê «1 comentário»", (await ate(() => visivel(botaoAna), 60_000)) >= 0)
  await botaoAna.click()
  const fioAna = ana.page.getByRole("region", { name: new RegExp(`^Coment.rios: ${PERGUNTA}`) })
  check("no computador, o fio abre no sítio", (await ate(() => visivel(fioAna.getByText(COMENTARIO)), 15_000)) >= 0 && (await ana.page.getByRole("dialog").count()) === 0)
  await fioAna.getByRole("button", { name: /^Responder a Bruno$/ }).click()
  await fioAna.getByPlaceholder("Escreve um comentário").fill(RESPOSTA)
  await fioAna.getByRole("button", { name: "Enviar" }).click()
  check("a resposta aparece na Ana", (await ate(() => visivel(fioAna.getByText(RESPOSTA)), 30_000)) >= 0)
  await retratar(ana.page, "4-ana-fio-no-sitio")
  check("a resposta chega à folha aberta do Bruno, ao vivo", (await ate(() => visivel(folha.getByText(RESPOSTA)), 60_000)) >= 0)
  await retratar(bruno.page, "4-bruno-resposta-ao-vivo-390")

  // 5. Moderation.
  check("o Bruno não tem «Apagar» no comentário da Ana", (await folha.getByRole("button", { name: /^Apagar o coment.rio de Ana$/ }).count()) === 0)
  await fioAna.getByRole("button", { name: /^Apagar o coment.rio de Bruno$/ }).click()
  const confirmar = ana.page.getByRole("alertdialog")
  await confirmar.getByRole("button", { name: "Apagar" }).click()
  check("na Ana o comentário fica sem texto", (await ate(async () => !(await visivel(fioAna.getByText(COMENTARIO))), 30_000)) >= 0)
  check(
    "no Bruno: «Comentário apagado por moderação.» e o texto sai",
    (await ate(async () => (await visivel(folha.getByText("Comentário apagado por moderação."))) && !(await visivel(folha.getByText(COMENTARIO))), 60_000)) >= 0,
  )
  check("a resposta da Ana continua no sítio dela", await visivel(folha.getByText(RESPOSTA)))
  await retratar(bruno.page, "5-bruno-apagado-por-moderacao-390")

  // 6. Two real tabs of Ana's browser.
  const b = await ana.ctx.newPage()
  vigiar(b, "ana-separador-b")
  await b.goto(srv.APP, { waitUntil: "domcontentloaded" })
  check(`o separador B espera («${ESPERA_SEPARADOR}»)`, (await ate(() => visivel(b.getByText(ESPERA_SEPARADOR)), 60_000)) >= 0)
  await b.getByRole("button", { name: "Usar este separador" }).click()
  // Taking the vault over opens it again: the passphrase.
  const campo = b.locator('.gate-card input[type="password"]').first()
  await campo.waitFor({ timeout: 30_000 })
  await campo.fill(FRASE)
  await b.getByRole("button", { name: "Entrar", exact: true }).click()
  await dentro(b)
  check("o separador A cede", (await ate(() => visivel(ana.page.getByText(ESPERA_SEPARADOR)), 60_000)) >= 0)
  await abrirCanal(b, CANAL)
  await linhaDaSala(b, SALA).locator("button.room").click()
  const botaoB = b.getByRole("button", { name: "1 comentário" })
  check("no separador B, a votação tem «1 comentário» (o apagado não conta)", (await ate(() => visivel(botaoB), 60_000)) >= 0)
  await botaoB.click()
  const fioB = b.getByRole("region", { name: new RegExp(`^Coment.rios: ${PERGUNTA}`) })
  check("o separador B lê o fio", (await ate(() => visivel(fioB.getByText(RESPOSTA)), 30_000)) >= 0)
  await fioB.getByPlaceholder("Escreve um comentário").fill(DO_SEPARADOR_B)
  await fioB.getByRole("button", { name: "Enviar" }).click()
  check("o comentário do separador B chega ao Bruno", (await ate(() => visivel(folha.getByText(DO_SEPARADOR_B)), 60_000)) >= 0)
  await retratar(b, "6-ana-separador-b")
  await retratar(bruno.page, "6-bruno-do-separador-b-390")

  check("ninguém tem erros na página", registo.length === 0, registo.join(" | "))
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
  for (const a of abertos) await a.page.screenshot({ path: join(CAPTURAS, `falha-${a.nome}.png`) }).catch(() => {})
}
for (const b of browsers) await b.close().catch(() => {})
srv.fechar()
console.log(`\nCapturas: ${CAPTURAS}`)
process.exit(resumo() ? 0 : 1)
