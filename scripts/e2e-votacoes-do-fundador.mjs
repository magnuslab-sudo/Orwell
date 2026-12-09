/**
 * The founder (or an admin) creates a polls room and a poll; the other member sees
 * it and votes (fix/founder-polls, 12/2026). Live, through the interface only.
 *
 *   npm run build && node --dns-result-order=ipv4first scripts/e2e-votacoes-do-fundador.mjs [etiqueta]
 *   CRIADOR=fundador|admin         who creates the room and the poll (default fundador). With admin,
 *                                  Ana founds, gives Bruno a manager's role ("gerir salas", "criar
 *                                  votações"), and Bruno creates.
 *   MOTOR=chromium|webkit          the creator's engine (default chromium); the other person uses the other one
 *   ECRA=computador|telemovel      the creator's screen (default computador: creator 1280 px mouse,
 *                                  the other 390 px touch; telemovel swaps them)
 *   PRIVADA=1                      the polls room is private ("Sala privada"): reserved, with no
 *                                  group until its first poll (D2). The bug of 1.4.9 lived here.
 *
 * Through the interface:
 *  1. the creator makes a polls room from the tree's "Nova sala" ("Votações" type);
 *  2. the polls room offers "Nova votação" to the creator, and the poll appears as a card;
 *  3. private only: the creator gives the other person access ("Acesso");
 *  4. the other person sees the room and the poll, and votes; the creator sees the vote;
 *  5. nothing scrolls sideways on the phone, and no page errors anywhere.
 *
 * Setup (friendship, community, invite, the admin role, the access sheet) runs at 1280 px;
 * what is measured runs at each person's own width.
 *
 * ALL LOCAL AND DISPOSABLE: ports 8966 and 8967. Captures in
 * `.verify-data/e2e-votacoes-do-fundador/<etiqueta>-<variant>-<date>/`.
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
const ADMIN = process.env.CRIADOR === "admin"
const MOTOR_CRIADOR = process.env.MOTOR === "webkit" ? "webkit" : "chromium"
const MOTOR_OUTRO = MOTOR_CRIADOR === "webkit" ? "chromium" : "webkit"
const CRIADOR_NO_TELEMOVEL = process.env.ECRA === "telemovel"
const PRIVADA = process.env.PRIVADA === "1"
const VARIANTE = `${ADMIN ? "gestor" : "fundador"}-${MOTOR_CRIADOR}-${CRIADOR_NO_TELEMOVEL ? "390" : "1280"}${PRIVADA ? "-privada" : "-aberta"}`
const FRASE = "frase-de-verificacao-2026"
const CANAL = "lagar"
const SALA = "votos"
const PERGUNTA = "Jantar na sexta?"
const CAPTURAS = join(RAIZ, ".verify-data/e2e-votacoes-do-fundador", `${ETIQUETA}-${VARIANTE}-${new Date().toISOString().replace(/[:.]/g, "-")}`)
mkdirSync(CAPTURAS, { recursive: true })
const motores = { chromium, webkit }
const COMPUTADOR = { width: 1280, height: 860 }
const TELEMOVEL = { width: 390, height: 844 }

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8966, servidor: 8967, sfu: 0, etiqueta: "votacoes-do-fundador" })
const browsers = []
const abertos = []
const registo = []

async function abrir(motor, nome, telemovel) {
  const b = await motores[motor].launch({ headless: true })
  browsers.push(b)
  const ctx = await b.newContext({ locale: "pt-PT", viewport: COMPUTADOR, ...(telemovel ? { hasTouch: true } : {}) })
  const page = await ctx.newPage()
  page.on("pageerror", (erro) => registo.push(`${nome} PAGEERROR ${erro.message}`))
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  const aparelho = { nome, browser: b, ctx, page, telemovel }
  abertos.push(aparelho)
  return aparelho
}

const retratar = (page, nome) => page.screenshot({ path: join(CAPTURAS, `${nome}.png`) }).catch(() => {})
const linhaDaSala = (page, nome) => page.locator(".room-row", { has: page.locator(`.room-name:text-is("${nome}")`) }).first()
const visivel = (locator) => locator.first().isVisible().catch(() => false)
const aSuaLargura = (p) => p.page.setViewportSize(p.telemovel ? TELEMOVEL : COMPUTADOR)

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

/** Opens a room from the tree (the drawer on a phone, with the community chosen). */
async function abrirSala(page, nome) {
  if (await noTelemovel(page)) await mostrarLista(page, CANAL)
  await linhaDaSala(page, nome).locator("button.room").click()
  await espera(500)
}

try {
  const ana = await abrir(ADMIN ? MOTOR_OUTRO : MOTOR_CRIADOR, "ana", ADMIN ? !CRIADOR_NO_TELEMOVEL : CRIADOR_NO_TELEMOVEL)
  await criarConta(ana.page, { nome: "Ana", frase: FRASE, servidor: srv.NOME })
  await dentro(ana.page)
  const bruno = await abrir(ADMIN ? MOTOR_CRIADOR : MOTOR_OUTRO, "bruno", ADMIN ? CRIADOR_NO_TELEMOVEL : !CRIADOR_NO_TELEMOVEL)
  await criarConta(bruno.page, { nome: "Bruno", frase: FRASE, servidor: srv.NOME })
  await dentro(bruno.page)
  const [enderecoAna, enderecoBruno] = contasDoServidor(srv.base)
  await pedirAmizade(bruno.page, enderecoAna)
  check("a Ana aceita a amizade do Bruno", (await aceitarAmizade(ana.page)) >= 0)
  await criarCanal(ana.page, CANAL)
  await convidar(ana.page, CANAL, enderecoBruno)
  // `aceitarConvite` also asks for the sidebar line to be visible by its slug; the fact here is
  // that Bruno can open the community.
  await aceitarConvite(bruno.page, CANAL, { espera: 60_000 })
  check("o Bruno entra na comunidade", await abrirCanal(bruno.page, CANAL).then(() => true, () => false))
  await abrirCanal(ana.page, CANAL)

  if (ADMIN) {
    /*
      A manager's role, made in the community's properties: "gerir salas" and "criar votações".
      The built-in "Administrador" cannot be given from a profile while the community declares
      no role (the profile lists declared roles only), so the e2e uses a declared role; the core
      tests cover the built-in admin (`session.fundador-tem-tudo`, `session.salas-privadas-reservadas`).
    */
    await ana.page.locator(".channel-list .channel-row").filter({ has: ana.page.locator(".channel-name", { hasText: CANAL }) }).first().click({ button: "right" })
    await ana.page.getByRole("menuitem", { name: /propriedades/i }).first().click()
    const props = ana.page.getByRole("dialog").first()
    await props.getByRole("tab", { name: "Cargos", exact: true }).click()
    const painel = props.getByRole("tabpanel", { name: "Cargos" })
    await painel.getByRole("button", { name: "Novo cargo" }).click()
    await props.getByLabel("Nome do cargo", { exact: true }).fill("Gestor")
    await props.getByRole("tab", { name: "Permissões" }).click()
    // No "mudar o nome": since 12/2026 the tree's "Nova sala" asks "gerir salas", as the core does.
    for (const poder of ["gerir salas", "criar votações"]) {
      const interruptor = props.getByRole("switch", { name: poder, exact: true })
      if ((await interruptor.getAttribute("aria-checked")) !== "true") await interruptor.click()
    }
    await props.getByRole("button", { name: "Criar cargo" }).click()
    await painel.getByText("Gestor").first().waitFor({ timeout: 15_000 })
    await ana.page.keyboard.press("Escape")
    await abrirCanal(ana.page, CANAL)
    await ana.page.locator(".member-row").filter({ hasText: "Bruno" }).first().click()
    const caixa = ana.page.getByRole("switch", { name: "Gestor" }).first()
    await caixa.waitFor({ timeout: 15_000 })
    await caixa.click()
    check("a Ana dá ao Bruno o cargo de gestor", (await ate(async () => (await caixa.getAttribute("aria-checked")) === "true", 15_000)) >= 0)
    await ana.page.getByRole("button", { name: "Voltar" }).first().click().catch(() => {})
    await abrirCanal(ana.page, CANAL)
    // Bruno's device learns the role: his tree offers "Nova sala".
    check("o Bruno vê «Nova sala»", (await ate(() => visivel(bruno.page.locator("button.room-new")), 60_000)) >= 0)
  }
  const criador = ADMIN ? bruno : ana
  const outro = ADMIN ? ana : bruno
  for (const p of [ana, bruno]) await aSuaLargura(p)
  await espera(800)

  // 1. "Nova sala", type "Votações" (private with PRIVADA=1).
  const folha = criador.page.locator(".sheet").filter({ has: criador.page.locator(".kind-choice") })
  await naGaveta(criador.page, () => criador.page.locator("button.room-new").first().click())
  await folha.first().waitFor({ timeout: 10_000 })
  await folha.locator("input").first().fill(SALA)
  await folha.locator(".kind-choice").getByRole("button", { name: "Votações", exact: true }).click()
  const interruptor = folha.getByRole("switch", { name: "Sala privada" })
  if (PRIVADA) {
    check("há o interruptor «Sala privada»", await visivel(interruptor))
    if ((await interruptor.getAttribute("aria-checked")) !== "true") await interruptor.click()
  }
  await retratar(criador.page, "1-nova-sala-de-votacoes")
  await folha.locator(".sheet-actions button.primary").first().click()
  check("a sala de votações está na árvore de quem a criou", (await ate(() => naGaveta(criador.page, () => visivel(linhaDaSala(criador.page, SALA))), 30_000)) >= 0)

  // 2. A poll in it.
  await abrirSala(criador.page, SALA)
  const nova = criador.page.getByRole("button", { name: "Nova votação" })
  check(`a sala de votações oferece «Nova votação» (${ADMIN ? "gestor" : "fundador"})`, (await ate(() => visivel(nova), 20_000)) >= 0)
  await retratar(criador.page, "2-sala-de-votacoes")
  await nova.click()
  await criador.page.locator('.sheet input[placeholder="O que queres perguntar?"]').fill(PERGUNTA)
  const campos = criador.page.locator('.sheet input[placeholder="Resposta"]')
  await campos.nth(0).fill("Sim")
  await campos.nth(1).fill("Não")
  await criador.page.locator(".sheet-actions button.primary").first().click()
  const cartaoDoCriador = criador.page.locator(".votacoes-pagina-cartao", { hasText: PERGUNTA })
  check("a votação aparece como cartão em quem a criou", (await ate(() => visivel(cartaoDoCriador), 30_000)) >= 0)
  const avisos = await criador.page.locator(".toast, .error").allInnerTexts().catch(() => [])
  check("nenhum erro ao criar a votação", !avisos.some((t) => /Erro \d+/.test(t)), avisos.join(" | "))
  await retratar(criador.page, "2-votacao-criada")

  // 3. Private: access for the other person, from the room menu (setup, at 1280 px). Not with the
  //    manager: the other person is the founder, who always has access (and the room menu gives a
  //    manager without "mudar o nome" no "Acesso" entry: a 1.4.10 item, see the report).
  if (PRIVADA && !ADMIN) {
    await criador.page.setViewportSize(COMPUTADOR)
    await espera(500)
    // From a phone layout, the wide sidebar shows no community until one is opened.
    await abrirCanal(criador.page, CANAL)
    await linhaDaSala(criador.page, SALA).click({ button: "right" })
    const menu = criador.page.locator(".context-menu").first()
    await menu.waitFor({ timeout: 10_000 })
    await menu.getByRole("menuitem", { name: "Acesso" }).click()
    const acesso = criador.page.getByRole("dialog").first()
    await acesso.waitFor({ timeout: 10_000 })
    const caixa = acesso.locator("label.checkbox-row").filter({ hasText: outro === ana ? "Ana" : "Bruno" }).locator("input")
    // The founder always has access: the manager's sheet lists her as fixed, and there is nothing to save.
    if (await visivel(caixa)) {
      await caixa.check()
      await acesso.getByRole("button", { name: "Guardar" }).click()
    } else await acesso.getByRole("button", { name: "Cancelar" }).click()
    await acesso.waitFor({ state: "detached", timeout: 30_000 })
    await aSuaLargura(criador)
    await espera(500)
  }

  // 4. The other person sees it and votes.
  check("a sala chega à outra pessoa", (await ate(() => naGaveta(outro.page, () => visivel(linhaDaSala(outro.page, SALA))), 90_000, 1000)) >= 0)
  await abrirSala(outro.page, SALA)
  const cartaoDoOutro = outro.page.locator(".votacoes-pagina-cartao", { hasText: PERGUNTA })
  check("a outra pessoa vê a votação como cartão", (await ate(() => visivel(cartaoDoOutro), 60_000)) >= 0)
  await cartaoDoOutro.locator("button.votacao-opcao").first().click()
  const contaDe = (cartao) => cartao.locator(".votacao-conta").first().innerText().catch(() => null)
  check("o voto conta em quem votou", (await ate(async () => (await contaDe(cartaoDoOutro)) === "1", 30_000)) >= 0, `${await contaDe(cartaoDoOutro)}`)
  await abrirSala(criador.page, SALA)
  check("quem criou vê o voto", (await ate(async () => (await contaDe(cartaoDoCriador)) === "1", 60_000)) >= 0, `${await contaDe(cartaoDoCriador)}`)
  await retratar(outro.page, "4-votou")
  await retratar(criador.page, "4-ve-o-voto")

  // 5. The phone, and errors.
  const telemovel = [ana, bruno].find((p) => p.telemovel)
  const largura = await telemovel.page.evaluate(() => document.documentElement.scrollWidth)
  check("nada desliza para o lado no telemóvel", largura <= TELEMOVEL.width, `scrollWidth ${largura}`)
  check("ninguém tem erros na página", registo.length === 0, registo.join(" | "))
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
  for (const a of abertos) await a.page.screenshot({ path: join(CAPTURAS, `falha-${a.nome}.png`) }).catch(() => {})
}
for (const b of browsers) await b.close().catch(() => {})
await srv.fechar()
console.log(`\nVariante: ${VARIANTE}\nCapturas: ${CAPTURAS}`)
process.exit(resumo() ? 0 : 1)
