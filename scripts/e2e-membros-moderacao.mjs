/**
 * The Members and Moderation tabs of community properties (1.4.11), in the
 * real app with a real homeserver, as a founder, an admin and a plain member.
 *
 *   npm run build && node scripts/e2e-membros-moderacao.mjs [chromium|webkit]
 *   E2E_CAPTURAS=<folder> ...   (where the screenshots go; default .verify-data/prova-membros-moderacao)
 *
 * Every account runs on the engine given (Chromium by default). Through the interface:
 *  1. Ana founds "clube"; Bruno and Carla join. The Events tab is gone. Ana's
 *     Members tab lists the three, searches, sorts, and gives Bruno the admin
 *     role inline. No horizontal scroll at 1280.
 *  2. Bruno, now admin, opens Moderation and times Carla out for 10 minutes.
 *     The tab says that older apps may not follow it.
 *  3. Carla (plain member) sees the timeout in place of the writing box, and
 *     her properties have no Members or Moderation tab. Ana sees Carla in the
 *     timeouts list. Bruno's sheet for Ana (the founder) offers no kick or ban.
 *  4. Bruno lifts it; Carla writes again and Ana reads her.
 *  5. Ana turns slow mode on in "geral" (30 s). Carla sees the line under the
 *     box; her second message within the wait does not go out, and Ana never
 *     reads it.
 *  6. At 390 px: Ana's Members list fills the panel and a tap opens the
 *     member's sheet; Carla's slow mode line. No horizontal scroll.
 *  7. Ana bans Carla from her sheet (the name written, as always). The Bans
 *     tab lists her, and Moderation points there.
 *  8. Two tabs: a second tab of Ana's browser waits while the first is open,
 *     takes over when it closes, and shows the same Members and Bans.
 *
 * All local and disposable (`servidor-descartavel.mjs`), ports 8741 to 8743.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { criarConta } from "./conta.mjs"
import { aceitarConvite, convidar } from "./convite.mjs"
import { abrirCanal, aceitarAmizade, ate, contasDoServidor, criarCanal, dentro, dizer, ouviu, pedirAmizade, verificador } from "./fase7-comum.mjs"
import { levantarServidor, RAIZ } from "./servidor-descartavel.mjs"

const NOME_DO_MOTOR = process.argv[2] === "webkit" ? "webkit" : "chromium"
const MOTOR = NOME_DO_MOTOR === "webkit" ? webkit : chromium
const FRASE = "frase-de-verificacao-2026"
const CANAL = "clube"
/** A line the script writes (through `dizer`), searched by variable. */
const SEGUNDA = "segunda cedo demais"
const CAPTURAS = join(process.env.E2E_CAPTURAS ?? join(RAIZ, ".verify-data/prova-membros-moderacao"), NOME_DO_MOTOR)
mkdirSync(CAPTURAS, { recursive: true })

const { check, resumo } = verificador()
const srv = await levantarServidor({ frente: 8741, servidor: 8742, sfu: 0, etiqueta: `membros-moderacao-${NOME_DO_MOTOR}` })
const browsers = []
const abertos = []
const registo = []

async function abrir(nome, browser = null) {
  const b = browser ?? (await MOTOR.launch({ headless: true }))
  if (!browser) browsers.push(b)
  const ctx = await b.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 } })
  const page = await ctx.newPage()
  vigiar(page, nome)
  await page.goto(srv.APP, { waitUntil: "domcontentloaded" })
  const aparelho = { nome, browser: b, ctx, page }
  abertos.push(aparelho)
  return aparelho
}

function vigiar(page, nome) {
  page.on("pageerror", (erro) => registo.push(`${nome} PAGEERROR ${erro.message}`))
  page.on("console", (m) => {
    if (m.type() === "error") registo.push(`${nome} CONSOLA ${m.text().slice(0, 300)}`)
  })
}

const naLista = async (page) => {
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click().catch(() => {})
  return (await ate(async () => (await page.locator(".channel-name").allInnerTexts()).some((t) => t.trim() === CANAL), 60_000)) >= 0
}
const foto = (page, nome) => page.screenshot({ path: join(CAPTURAS, `${nome}.png`) })

async function semRolagem(page, rotulo) {
  const rola = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(`${rotulo}: sem rolagem horizontal`, !rola)
}

/** Open the community's properties on one tab, from the community menu. Returns the sheet. */
async function propriedades(page, aba) {
  await page.keyboard.press("Escape").catch(() => {})
  const linha = page.locator(".channel-list .channel-row").filter({ has: page.locator(".channel-name", { hasText: CANAL }) }).first()
  if (await linha.isVisible().catch(() => false)) {
    await linha.click({ button: "right" })
  } else {
    // Phone: the community menu is in the top bar.
    await page.locator(".topbar-comunidade").first().click()
  }
  await page.getByRole("menuitem", { name: /propriedades/i }).first().click()
  const folha = page.locator(".sheet.propriedades-do-canal, .sheet").filter({ has: page.getByRole("heading", { name: "Propriedades da comunidade" }) }).first()
  await folha.waitFor({ timeout: 15_000 })
  if (aba) {
    await folha.getByRole("tab", { name: aba, exact: true }).click()
    await folha.getByRole("tabpanel", { name: aba }).waitFor({ timeout: 15_000 })
  }
  return folha
}

async function fecharFolha(page) {
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
}

const linhaDoMembro = (folha, nome) => folha.locator(".membro-linha").filter({ has: folha.page().locator(".membro-nome", { hasText: nome }) }).first()

try {
  // 0. Three accounts, friendships, the community and the invites.
  const ana = await abrir("ana")
  await criarConta(ana.page, { nome: "Ana", frase: FRASE, servidor: srv.NOME })
  await dentro(ana.page)
  const bruno = await abrir("bruno", ana.browser)
  await criarConta(bruno.page, { nome: "Bruno", frase: FRASE, servidor: srv.NOME })
  await dentro(bruno.page)
  const carla = await abrir("carla", ana.browser)
  await criarConta(carla.page, { nome: "Carla", frase: FRASE, servidor: srv.NOME })
  await dentro(carla.page)
  const [enderecoAna, enderecoBruno, enderecoCarla] = contasDoServidor(srv.base)
  await pedirAmizade(bruno.page, enderecoAna)
  check("a Ana aceita a amizade do Bruno", (await aceitarAmizade(ana.page)) >= 0)
  await pedirAmizade(carla.page, enderecoAna)
  check("a Ana aceita a amizade da Carla", (await aceitarAmizade(ana.page)) >= 0)
  await criarCanal(ana.page, CANAL)
  check("a Ana convida o Bruno", await convidar(ana.page, CANAL, enderecoBruno))
  check("a Ana convida a Carla", await convidar(ana.page, CANAL, enderecoCarla))
  // A friend's invite may land already accepted: the proof is the community in the list.
  check("o Bruno entra na comunidade", (await aceitarConvite(bruno.page, CANAL, { espera: 60_000 })) || (await naLista(bruno.page)))
  check("a Carla entra na comunidade", (await aceitarConvite(carla.page, CANAL, { espera: 60_000 })) || (await naLista(carla.page)))
  for (const p of [ana, bruno, carla]) await abrirCanal(p.page, CANAL)

  // 1. Ana's Members tab.
  {
    const folha = await propriedades(ana.page, "Membros")
    check("a aba Eventos já não existe", (await folha.getByRole("tab", { name: "Eventos" }).count()) === 0)
    const tres = await ate(async () => (await folha.locator(".membro-linha").count()) === 3, 60_000)
    check("a Ana vê os três membros", tres >= 0, String(await folha.locator(".membro-linha").count()))
    const datas = await folha.locator(".membro-detalhe").allInnerTexts()
    check("a Ana vê quando cada um entrou (fundou aqui: nenhum \"antes de\")", datas.every((t) => /Entrou a/.test(t)), datas.join("|"))
    const ponto = await linhaDoMembro(folha, "Ana").getByRole("img", { name: "Online" }).count()
    check("a linha da Ana tem o ponto de online", ponto === 1)
    check("a linha da Ana diz Fundador e Tu", /Fundador/.test(await linhaDoMembro(folha, "Ana").innerText()) && /Tu/.test(await linhaDoMembro(folha, "Ana").innerText()))
    await folha.getByRole("searchbox").fill("car")
    check("procurar \"car\" deixa só a Carla", (await ate(async () => (await folha.locator(".membro-linha").count()) === 1, 5_000)) >= 0)
    await folha.getByRole("searchbox").fill("")
    await folha.getByRole("combobox", { name: "Ordenar por" }).selectOption("nome")
    const ordem = await folha.locator(".membro-linha .membro-nome").allInnerTexts()
    check("por nome: Ana, Bruno, Carla", ordem.map((t) => t.split("\n")[0].replace(/(Tu|Fundador)/g, "").trim()).join(",") === "Ana,Bruno,Carla", ordem.join("|"))
    await linhaDoMembro(folha, "Bruno").getByRole("combobox", { name: "Dar um cargo a" }).selectOption({ label: "Administrador" })
    const deu = await ate(async () => (await linhaDoMembro(folha, "Bruno").locator(".membro-cargo").allInnerTexts()).some((t) => t.includes("Administrador")), 30_000)
    check("a Ana dá Administrador ao Bruno na linha", deu >= 0)
    await foto(ana.page, "1-ana-membros-1280")
    await semRolagem(ana.page, "Membros a 1280 px")
    await fecharFolha(ana.page)
  }

  // 2. Bruno, admin, times Carla out.
  {
    const ehAdmin = await ate(async () => {
      const folha = await propriedades(bruno.page)
      const tem = (await folha.getByRole("tab", { name: "Moderação", exact: true }).count()) > 0
      await fecharFolha(bruno.page)
      return tem
    }, 60_000, 2_000)
    check("o Bruno, admin, vê a aba Moderação", ehAdmin >= 0)
    const folha = await propriedades(bruno.page, "Moderação")
    check("a Moderação diz que as versões antigas podem não cumprir", (await folha.innerText()).includes("Pessoas com versões antigas da app podem não cumprir isto até actualizarem."))
    await folha.getByRole("searchbox", { name: "Procurar o membro a silenciar" }).fill("Carla")
    await folha.getByRole("button", { name: "Carla", exact: true }).click()
    const dialogo = bruno.page.getByRole("dialog", { name: "Silenciar" })
    await dialogo.getByRole("radio", { name: "10 minutos" }).check()
    await foto(bruno.page, "2-bruno-dialogo-silencio-1280")
    await dialogo.getByRole("button", { name: "Silenciar", exact: true }).click()
    const naLista = await ate(async () => (await folha.locator(".lista-de-silenciados").innerText().catch(() => "")).includes("Carla"), 30_000)
    check("o Bruno vê a Carla na lista de silenciados", naLista >= 0)
    await foto(bruno.page, "2-bruno-moderacao-1280")
    // Bruno may not kick or ban the founder.
    await folha.getByRole("tab", { name: "Membros", exact: true }).click()
    await linhaDoMembro(folha, "Ana").getByRole("button", { name: "Acções para" }).click()
    const daAna = bruno.page.getByRole("dialog", { name: "Ana" })
    check("o Bruno não tem Expulsar nem Banir sobre a fundadora", (await daAna.getByRole("button", { name: /Expulsar|Banir/ }).count()) === 0)
    await daAna.getByRole("button", { name: "Fechar" }).click()
    await fecharFolha(bruno.page)
  }

  // 3. Carla, plain member, in a timeout.
  {
    const trancada = await ate(async () => (await carla.page.locator(".chat-escrita-trancada").innerText().catch(() => "")).includes("Estás silenciado nesta comunidade até"), 60_000)
    check("a Carla vê o silêncio no lugar da caixa de escrita", trancada >= 0)
    check("a Carla não tem a caixa de escrita", (await carla.page.locator('textarea[placeholder="Escreve uma mensagem"]').count()) === 0)
    await foto(carla.page, "3-carla-silenciada-1280")
    const folha = await propriedades(carla.page)
    check("a Carla não vê Membros nem Moderação", (await folha.getByRole("tab", { name: /Membros|Moderação/ }).count()) === 0)
    await fecharFolha(carla.page)
    const daAna = await propriedades(ana.page, "Moderação")
    const ve = await ate(async () => (await daAna.locator(".lista-de-silenciados").innerText().catch(() => "")).includes("Carla"), 30_000)
    check("a Ana vê a Carla silenciada pelo Bruno", ve >= 0)
    check("e por quem", (await daAna.locator(".lista-de-silenciados").innerText()).includes("por Bruno"))
    await foto(ana.page, "3-ana-moderacao-1280")
    await fecharFolha(ana.page)
  }

  // 4. Bruno lifts; Carla writes again.
  {
    const folha = await propriedades(bruno.page, "Moderação")
    await folha.locator(".lista-de-silenciados li").filter({ hasText: "Carla" }).getByRole("button", { name: "Tirar" }).click()
    const vazia = await ate(async () => (await folha.innerText()).includes("Ninguém está silenciado."), 30_000)
    check("o Bruno tira o silêncio", vazia >= 0)
    await fecharFolha(bruno.page)
    const caixa = await ate(async () => (await carla.page.locator('textarea[placeholder="Escreve uma mensagem"]').count()) > 0, 60_000)
    check("a caixa de escrita volta à Carla", caixa >= 0)
    await dizer(carla.page, "voltei a escrever")
    check("a Ana lê a Carla outra vez", (await ouviu(ana.page, "voltei a escrever", 60_000)) >= 0)
  }

  // 5. Slow mode in "geral".
  {
    const folha = await propriedades(ana.page, "Moderação")
    await folha.getByRole("combobox", { name: "Modo lento em #" }).first().selectOption("30")
    check("a Ana liga o modo lento", (await ate(async () => (await folha.innerText()).includes("Modo lento guardado."), 30_000)) >= 0)
    await fecharFolha(ana.page)
    const linha = await ate(async () => (await carla.page.locator(".aviso-modo-lento").innerText().catch(() => "")).includes("uma mensagem a cada 30 segundos"), 60_000)
    check("a Carla vê a linha do modo lento", linha >= 0)
    // Slow mode counts from her last line, written before it was on: wait it out first.
    await carla.page.waitForTimeout(31_000)
    await dizer(carla.page, "primeira com modo lento")
    check("a Ana lê a primeira", (await ouviu(ana.page, "primeira com modo lento", 60_000)) >= 0)
    const espera = await ate(async () => (await carla.page.locator(".aviso-modo-lento").innerText().catch(() => "")).includes("Podes escrever outra vez daqui a"), 10_000)
    check("a Carla vê quanto falta", espera >= 0)
    await foto(carla.page, "5-carla-modo-lento-1280")
    await dizer(carla.page, SEGUNDA)
    await ana.page.waitForTimeout(5_000)
    check("a Ana não lê a segunda", (await ana.page.getByText(SEGUNDA).count()) === 0)
  }

  // 6. The phone.
  {
    // Opened wide, then the window narrows: the sheet and the list follow the width.
    const folha = await propriedades(ana.page, "Membros")
    await ana.page.setViewportSize({ width: 390, height: 844 })
    await ana.page.waitForTimeout(800)
    await folha.locator(".membro-linha").first().waitFor({ timeout: 15_000 })
    await foto(ana.page, "6-ana-membros-390")
    await semRolagem(ana.page, "Membros a 390 px")
    await linhaDoMembro(folha, "Carla").getByRole("button", { name: "Acções para" }).click()
    const sheet = ana.page.getByRole("dialog", { name: "Carla" })
    await sheet.waitFor({ timeout: 10_000 })
    check("no telemóvel, tocar abre a folha da Carla com Banir", (await sheet.getByRole("button", { name: "Banir" }).count()) === 1)
    await ana.page.waitForTimeout(600) // the sheet fades in
    await foto(ana.page, "6-ana-folha-da-carla-390")
    await semRolagem(ana.page, "a folha do membro a 390 px")
    await sheet.getByRole("button", { name: "Fechar" }).click()
    await folha.getByRole("tab", { name: "Moderação", exact: true }).click()
    await foto(ana.page, "6-ana-moderacao-390")
    await semRolagem(ana.page, "Moderação a 390 px")
    await fecharFolha(ana.page)
    await carla.page.setViewportSize({ width: 390, height: 844 })
    await carla.page.waitForTimeout(800)
    await foto(carla.page, "6-carla-modo-lento-390")
    await semRolagem(carla.page, "a Carla a 390 px")
    await ana.page.setViewportSize({ width: 1280, height: 860 })
    await ana.page.waitForTimeout(800)
  }

  // 7. Ana bans Carla from her sheet.
  {
    await abrirCanal(ana.page, CANAL)
    const folha = await propriedades(ana.page, "Membros")
    await linhaDoMembro(folha, "Carla").getByRole("button", { name: "Acções para" }).click()
    await ana.page.getByRole("dialog", { name: "Carla" }).getByRole("button", { name: "Banir" }).click()
    const confirmar = ana.page.getByRole("alertdialog").or(ana.page.getByRole("dialog", { name: /Banir Carla/ })).first()
    await confirmar.waitFor({ timeout: 10_000 })
    await confirmar.locator("input").first().fill("Carla")
    await foto(ana.page, "7-ana-confirmar-ban-1280")
    await confirmar.getByRole("button", { name: "Banir", exact: true }).click()
    const saiu = await ate(async () => (await folha.locator(".membro-linha").count()) === 2, 60_000)
    check("a Carla sai da lista de membros", saiu >= 0, String(await folha.locator(".membro-linha").count()))
    await folha.getByRole("tab", { name: "Moderação", exact: true }).click()
    check("a Moderação aponta para Banimentos", (await folha.innerText()).includes("As pessoas banidas estão em Banimentos."))
    await folha.getByRole("button", { name: "Abrir Banimentos" }).click()
    const lista = await ate(async () => (await folha.locator(".lista-de-banimentos").innerText().catch(() => "")).includes("Carla"), 30_000)
    check("Banimentos lista a Carla", lista >= 0)
    await foto(ana.page, "7-ana-banimentos-1280")
    await fecharFolha(ana.page)
  }

  // 8. Two tabs of Ana's browser.
  {
    const segundo = await ana.ctx.newPage()
    vigiar(segundo, "ana-2")
    await segundo.goto(srv.APP, { waitUntil: "domcontentloaded" })
    const espera = await ate(async () => (await segundo.locator("body").innerText().catch(() => "")).includes("Já tens o Orwell aberto noutro separador."), 30_000)
    check("o segundo separador espera pelo primeiro", espera >= 0)
    await foto(segundo, "8-ana-segundo-separador-espera")
    await ana.page.close()
    const pede = await ate(async () => (await segundo.locator('input[type="password"]').count()) > 0 || (await segundo.locator(".channel-list, .app").count()) > 0, 60_000)
    if (pede >= 0 && (await segundo.locator('input[type="password"]').count()) > 0) {
      await segundo.locator('input[type="password"]').first().fill(FRASE)
      await segundo.keyboard.press("Enter")
    }
    await dentro(segundo)
    await abrirCanal(segundo, CANAL)
    const folha = await propriedades(segundo, "Membros")
    check("no segundo separador, os membros são dois", (await ate(async () => (await folha.locator(".membro-linha").count()) === 2, 30_000)) >= 0)
    await folha.getByRole("tab", { name: "Banimentos", exact: true }).click()
    check("e Banimentos tem a Carla", (await folha.locator(".lista-de-banimentos").innerText().catch(() => "")).includes("Carla"))
    await foto(segundo, "8-ana-segundo-separador-banimentos")
  }
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
  for (const a of abertos) {
    const texto = await a.page.locator("body").innerText({ timeout: 2000 }).catch(() => "(fechado)")
    console.log(`--- ${a.nome} mostra: "${texto.replace(/\s+/g, " ").slice(0, 600)}"`)
    await a.page.screenshot({ path: join(CAPTURAS, `falha-${a.nome}.png`) }).catch(() => {})
  }
}
for (const linha of registo.slice(-40)) console.log(linha)

for (const b of browsers) await b.close().catch(() => {})
srv.fechar()
console.log(`\nCapturas: ${CAPTURAS}`)
process.exit(resumo() ? 0 : 1)
