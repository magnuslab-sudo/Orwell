/**
 * Keyboard gestures in real browsers (1.4.16), one part at a time.
 *   npm run build
 *   node scripts/e2e-gestures.mjs                          (every part, chromium, webkit, firefox)
 *   E2E_PARTES=go-to E2E_MOTORES=webkit node scripts/e2e-gestures.mjs
 *
 * Ana (this core, in Node) founds two communities, "Olaria" and "Fornalha", gives
 * "Fornalha" a room "Fornos", lists both in Explore and goes offline. Then, in each
 * engine, ONE AT A TIME, a fresh browser profile creates an account and joins both
 * from Explore.
 *
 * Part "go-to" (F7, Mod+K): with "Olaria" open and the focus in the text box,
 * Ctrl+K (Cmd+K in WebKit) opens "Ir para"; typing part of "Fornos" and Enter opens
 * "Fornalha" on that room. Every request and every WebSocket frame the page sends
 * while the field holds text is recorded: none carries the typed text.
 *
 * Part "read" (F8, Esc and Shift+Esc, Mod+/): Olaria has a second room, "Barro". With
 * Olaria open on its first room, Ana comes back and writes 3 messages in "Barro", whose
 * line turns unread. "Ir para" open, Esc only closes it: "Barro" stays unread. Then Esc
 * in the text box: "Barro" is read, and the status region says "Sala marcada como
 * lida.", and a room that is not open stays unread (1.4.17). One more message, Shift+Esc:
 * read, "Comunidade marcada como lida.". Mod+/
 * opens "Atalhos de teclado", and Esc closes it. Chromium only, two real tabs of the
 * same profile: tab B takes over and shows "Barro" read.
 *
 * Part "captures" (Chromium only, after the others): "Ir para" and "Atalhos de teclado"
 * in the dark, light and Aurora themes, at 1280 px, into `capturas/ir-para/` and
 * `capturas/atalhos/`.
 *
 * Other parts (edit, drop, commands) belong to the slices that add them.
 *
 * Local by construction (`servidor-descartavel.mjs`, with `ENCLAVE_EXPLORAR=on`),
 * ports 8838 and 8839 (`E2E_PORTA_DA_FRENTE`, `E2E_PORTA_DO_SERVIDOR`). Screenshots
 * in `capturas/gestures-*`.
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

const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8838), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8839) }
const MOTORES = (process.env.E2E_MOTORES ?? "chromium,webkit,firefox").split(",").map((m) => m.trim()).filter(Boolean)
const PARTES = new Set((process.env.E2E_PARTES ?? "go-to,read,captures").split(",").map((p) => p.trim()).filter(Boolean))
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

/** Script data (given to `createSpace` and `upsertRoom`), not interface text. */
const OLARIA = "Olaria"
const FORNALHA = "Fornalha"
const FORNOS = "Fornos"
const BARRO = "Barro"
/** What is typed in "Ir para": part of the room name, and a word no message or name holds. */
const PROCURA = "rnos"
const NOMES_DAS_CONTAS = { chromium: "Rui", webkit: "Sara", firefox: "Tiago" }

const srv = await levantarServidor({ ...PORTS, etiqueta: "gestures", env: { ENCLAVE_EXPLORAR: "on" } })
const APP = `http://${srv.NOME}/app/`
let ana = null
let anaLigada = false

const cartao = (page, nome) => page.locator(".explorar-cartao", { has: page.getByRole("heading", { name: nome, exact: true }) }).first()

async function abrirExplorar(page) {
  await page.getByRole("button", { name: "Explorar comunidades", exact: true }).first().click({ timeout: 10_000 })
  await page.locator(".marketplace-main").first().waitFor({ timeout: 15_000 })
}

async function entrarPeloExplorar(page, nome) {
  await abrirExplorar(page)
  await cartao(page, nome).click({ timeout: 30_000 })
  await page.locator(".explorar-folha").getByRole("button", { name: "Entrar", exact: true }).click({ timeout: 10_000 })
  return temComunidade(page, nome, 60_000)
}

async function abrirComunidade(page, nome) {
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click().catch(() => {})
  await page.locator(".sidebar .channel-name", { hasText: nome }).first().click({ timeout: 30_000 })
  await caixa(page).waitFor({ timeout: 30_000 })
}

const caixa = (page) => page.locator(".chat-composer .composer-line textarea").first()
const comunidadeAberta = (page) => page.locator(".sidebar .channel-row.current .channel-name").first().innerText().catch(() => "")
const salaAberta = (page) => page.locator(".room-row.current .room-name").first().innerText().catch(() => "")

/** Everything the page sends: request URLs and bodies, and WebSocket frames, as text. */
function escutarARede(page) {
  const enviados = []
  page.on("request", (pedido) => enviados.push(`${pedido.url()} ${pedido.postData() ?? ""}`))
  page.on("websocket", (ws) =>
    ws.on("framesent", (trama) => enviados.push(typeof trama.payload === "string" ? trama.payload : Buffer.from(trama.payload).toString("latin1"))),
  )
  return enviados
}

const salaPorLer = (page, nome) => page.locator(".room-row.unread .room-name", { hasText: nome }).first()
const anuncio = (page) => page.locator("[data-anuncio-de-lido]").first().textContent().catch(() => "")

async function anaEscreve(canal, quantas) {
  for (let i = 0; i < quantas; i++) {
    await ana.session.send(canal, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: `Mensagem ${i + 1} no barro.`, room: "barro" })
    await wait(150)
  }
}

async function parteLer(page, motor, contexto, canais) {
  await abrirComunidade(page, OLARIA)
  const mod = motor === "webkit" ? "Meta" : "Control"
  await anaEscreve(canais[OLARIA], 3)
  check(`${motor} read: "Barro" fica por ler`, await salaPorLer(page, BARRO).waitFor({ timeout: 60_000 }).then(() => true, () => false))

  // A dialog takes Esc first.
  await caixa(page).click()
  await page.keyboard.press(`${mod}+KeyK`)
  const dialogo = page.getByRole("dialog", { name: "Ir para", exact: true })
  await dialogo.waitFor({ timeout: 10_000 })
  await page.keyboard.press("Escape")
  await dialogo.waitFor({ state: "detached", timeout: 10_000 })
  await wait(800)
  check(`${motor} read: com "Ir para" aberto, o Esc só o fecha`, (await salaPorLer(page, BARRO).count()) === 1 && (await anuncio(page)) === "")

  // Esc in the text box.
  await caixa(page).click()
  await page.keyboard.press("Escape")
  check(`${motor} read: a região de estado diz que a sala aberta foi marcada`, await until(async () => (await anuncio(page)) === "Sala marcada como lida.", 5_000), await anuncio(page))
  // 1.4.17: Esc marks the open room only. "Barro" was never opened, so it stays unread.
  await wait(1_500)
  check(`${motor} read: o Esc não dá por lida uma sala que não está aberta`, (await salaPorLer(page, BARRO).count()) === 1)

  // Shift+Esc.
  await anaEscreve(canais[OLARIA], 1)
  await salaPorLer(page, BARRO).waitFor({ timeout: 60_000 }).catch(() => {})
  await caixa(page).click()
  await page.keyboard.press("Shift+Escape")
  check(`${motor} read: o Shift+Esc dá a comunidade por lida`, await salaPorLer(page, BARRO).waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false))
  check(`${motor} read: "Comunidade marcada como lida."`, await until(async () => (await anuncio(page)) === "Comunidade marcada como lida.", 5_000), await anuncio(page))

  // The list.
  await page.keyboard.press(`${mod}+Slash`)
  const folha = page.getByRole("dialog", { name: "Atalhos de teclado", exact: true })
  check(`${motor} read: ${mod}+/ abre os atalhos`, await folha.waitFor({ timeout: 10_000 }).then(() => true, () => false))
  await page.screenshot({ path: join(CAPTURAS, `gestures-atalhos-${motor}.png`) })
  await page.keyboard.press("Escape")
  check(`${motor} read: e o Esc fecha-os`, await folha.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false))

  // Two real tabs (Chromium): B takes over and reads the same mark.
  if (motor === "chromium") {
    const b = await contexto.newPage()
    await b.goto(APP, { waitUntil: "domcontentloaded" })
    check("chromium read, dois separadores: o B espera", await b.getByText("Já tens o Orwell aberto noutro separador.").first().waitFor({ timeout: 30_000 }).then(() => true, () => false))
    await b.getByRole("button", { name: "Usar este separador", exact: true }).click({ timeout: 10_000 })
    const campo = b.locator('.gate-card input[type="password"]').first()
    const app = b.getByRole("button", { name: "Configurações", exact: true }).first()
    await campo.or(app).first().waitFor({ timeout: 60_000 })
    if (await campo.isVisible().catch(() => false)) {
      await campo.fill(FRASE)
      await b.getByRole("button", { name: "Entrar", exact: true }).click()
    }
    await app.waitFor({ timeout: 90_000 })
    await abrirComunidade(b, OLARIA)
    await wait(2_000)
    check('chromium read, dois separadores: no B "Barro" já está lida', (await salaPorLer(b, BARRO).count()) === 0)
    await b.close()
  }
}

async function entrarDeNovo(page) {
  const campo = page.locator('.gate-card input[type="password"]').first()
  const app = page.getByRole("button", { name: "Configurações", exact: true }).first()
  const tomar = page.getByRole("button", { name: "Usar este separador", exact: true })
  await campo.or(app).or(tomar).first().waitFor({ timeout: 60_000 })
  if (await tomar.isVisible().catch(() => false)) {
    await tomar.click()
    await campo.or(app).first().waitFor({ timeout: 60_000 })
  }
  if (await campo.isVisible().catch(() => false)) {
    await campo.fill(FRASE)
    await page.getByRole("button", { name: "Entrar", exact: true }).click()
  }
  await app.waitFor({ timeout: 90_000 })
}

async function parteCapturas(page) {
  const pastas = { f7: join(RAIZ, "capturas", "ir-para"), f8: join(RAIZ, "capturas", "atalhos") }
  for (const pasta of Object.values(pastas)) mkdirSync(pasta, { recursive: true })
  for (const tema of ["escuro", "claro", "aurora"]) {
    await page.evaluate((t) => {
      const actual = JSON.parse(localStorage.getItem("enclave.prefs") ?? "{}") ?? {}
      localStorage.setItem("enclave.prefs", JSON.stringify({ ...actual, tema: t }))
    }, tema)
    await page.reload({ waitUntil: "domcontentloaded" })
    await entrarDeNovo(page)
    await abrirComunidade(page, OLARIA)
    await wait(1_500)
    await caixa(page).click()
    await page.keyboard.press("Control+KeyK")
    const dialogo = page.getByRole("dialog", { name: "Ir para", exact: true })
    await dialogo.waitFor({ timeout: 10_000 })
    await wait(400)
    await page.screenshot({ path: join(pastas.f7, `ir-para-recentes-${tema}.png`) })
    await page.keyboard.type("o")
    await wait(400)
    await page.screenshot({ path: join(pastas.f7, `ir-para-${tema}.png`) })
    await page.keyboard.press("Escape")
    await dialogo.waitFor({ state: "detached", timeout: 10_000 })
    await page.keyboard.press("Control+Slash")
    const folha = page.getByRole("dialog", { name: "Atalhos de teclado", exact: true })
    await folha.waitFor({ timeout: 10_000 })
    await wait(400)
    await page.screenshot({ path: join(pastas.f8, `atalhos-${tema}.png`) })
    await page.keyboard.press("Escape")
    await folha.waitFor({ state: "detached", timeout: 10_000 })
    check(`chromium captures: ${tema}`, true)
  }
}

async function parteIrPara(page, motor, enviados) {
  await abrirComunidade(page, OLARIA)
  await caixa(page).click()
  const mod = motor === "webkit" ? "Meta" : "Control"
  await page.keyboard.press(`${mod}+KeyK`)
  const dialogo = page.getByRole("dialog", { name: "Ir para", exact: true })
  check(`${motor} go-to: ${mod}+K abre "Ir para" com o foco na caixa de escrita`, await dialogo.waitFor({ timeout: 10_000 }).then(() => true, () => false))
  const campo = dialogo.getByRole("combobox")
  check(`${motor} go-to: o foco está no campo`, await campo.evaluate((el) => el === document.activeElement).catch(() => false))
  check(`${motor} go-to: a caixa de escrita não recebeu o K`, (await caixa(page).inputValue()) === "")
  const antes = enviados.length
  await page.keyboard.type(PROCURA, { delay: 40 })
  await wait(800)
  await page.screenshot({ path: join(CAPTURAS, `gestures-go-to-${motor}.png`) })
  const primeira = await dialogo.getByRole("option").first().innerText().catch(() => "")
  check(`${motor} go-to: a primeira linha é a sala na sua comunidade`, primeira.includes(`${FORNOS} em ${FORNALHA}`), primeira)
  await page.keyboard.press("Enter")
  check(`${motor} go-to: Enter fecha o diálogo`, await dialogo.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false))
  check(`${motor} go-to: abre a outra comunidade`, await until(async () => (await comunidadeAberta(page)).includes(FORNALHA), 15_000), await comunidadeAberta(page))
  check(`${motor} go-to: e a sala`, await until(async () => (await salaAberta(page)) === FORNOS, 15_000), await salaAberta(page))
  await wait(1_500)
  const depois = enviados.slice(antes)
  /*
    Without the sealed values: a ciphertext is random base64, and a long one (a
    link card with its thumbnail) holds any four letters by chance once in a
    while. The typed text in the clear is never inside such a value.
  */
  const semCifras = (linha) => linha.replace(/"[A-Za-z0-9_+/=-]{40,}"/g, '""')
  const comOTexto = depois.filter((linha) => semCifras(linha).toLowerCase().includes(PROCURA))
  check(`${motor} go-to: nada do que saiu leva o texto escrito (${depois.length} pedidos e tramas desde a primeira letra)`, comOTexto.length === 0, comOTexto.slice(0, 2).join(" | ").slice(0, 300))
  // The page talks to the server through this socket: had it sent nothing at all, the check above would prove nothing.
  check(`${motor} go-to: a escuta vê o que a página envia (${enviados.length} no total)`, enviados.length > 0)
}

try {
  // ------------------------------------------------------------ Ana founds, lists and leaves
  const vault = new core.Vault(new MemoryVaultBackend())
  await vault.create("frase-passe-de-teste")
  const session = new core.Session(vault, { armazem: new core.ArmazemEmMemoria() })
  const identity = await session.createIdentity(srv.NOME)
  await session.escolherSalaComum?.(false)
  await session.connect()
  await session.updateProfile({ displayName: "Ana", donations: [] })
  ana = { session, address: identity.address }
  const canais = {}
  for (const nome of [OLARIA, FORNALHA]) {
    const canal = moradaDeSala(srv.NOME)
    await session.createSpace(canal, [], nome)
    check(`a Ana fundou ${nome}`, await until(() => session.founderOf(canal) === ana.address, 30_000))
    canais[nome] = canal
  }
  await session.upsertRoom(canais[FORNALHA], { room: "fornos", name: FORNOS, category: "", kind: "text", position: 1 })
  await session.upsertRoom(canais[OLARIA], { room: "barro", name: BARRO, category: "", kind: "text", position: 1 })
  check("o servidor tem o Explorar", await until(() => session.explore().available(), 10_000))
  for (const nome of [OLARIA, FORNALHA]) await session.explore().publish(canais[nome], { description: `A comunidade ${nome}.` })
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
      // From the first request: a WebSocket opened before listening would not be seen.
      const enviados = escutarARede(page)
      const erros = []
      page.on("pageerror", (e) => erros.push(e.message))
      await page.goto(APP, { waitUntil: "domcontentloaded" })
      await criarConta(page, { nome: NOMES_DAS_CONTAS[motor], servidor: srv.NOME, canalOficial: false })
      await page.getByRole("button", { name: "Configurações", exact: true }).first().waitFor({ timeout: 90_000 })
      for (const nome of [OLARIA, FORNALHA]) check(`${motor}: entrou em ${nome} pelo Explorar`, await entrarPeloExplorar(page, nome))

      if (PARTES.has("go-to")) await parteIrPara(page, motor, enviados)
      if (PARTES.has("read")) {
        if (!anaLigada) {
          await ana.session.connect()
          anaLigada = true
        }
        await parteLer(page, motor, contexto, canais)
      }
      if (PARTES.has("captures") && motor === "chromium") await parteCapturas(page)

      check(`${motor}: nenhum erro na página`, erros.length === 0, erros.slice(0, 3).join(" | "))
      await contexto.close()
    } finally {
      await browser.close()
    }
  }
  console.log(`\nmotores que correram: ${correram.join(", ")}; de fora: ${MOTORES.filter((m) => !correram.includes(m)).join(", ") || "nenhum"}`)
} finally {
  ana?.session.disconnect()
  await srv.fechar()
}

process.exit(resumo() ? 0 : 1)
