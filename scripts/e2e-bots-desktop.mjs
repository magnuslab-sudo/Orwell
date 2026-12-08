/**
 * The official bots in the real desktop app (1.4.8): the built `apps/client/out`
 * with its main process, opened by `secretaria.mjs` (its own data folder, its own
 * app name, no request to orwell.pt).
 *
 * 1. Ana creates "Clube". The Marketplace offers all four bots here (the desktop
 *    runs bots in the main process, with the network), RSS included.
 * 2. She adds the RSS bot with a local feed (a loopback HTTP server, no
 *    internet). Its status says "A funcionar", and the main process lists it running.
 * 3. "Terminar sessão": the bots stop first (the main process lists it stopped).
 * 4. She signs in again: the bot starts with her ("A funcionar"), and a new item of
 *    the feed reaches the room from the bot.
 *
 *   npm run build && node scripts/e2e-bots-desktop.mjs
 *
 * All local and disposable. Ports 8871 (front), 8872 (server), 8873 (feed).
 */
import http from "node:http"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { criarConta } from "./conta.mjs"
import { ate, criarCanal, dentro, verificador } from "./fase7-comum.mjs"
import { abrirSecretaria } from "./secretaria.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"

/** Screenshots: `E2E_CAPTURAS`, or `capturas/` in the repository. */
const CAPTURAS = process.env.E2E_CAPTURAS ?? join(RAIZ, "capturas")
mkdirSync(CAPTURAS, { recursive: true })

const FRASE = "frase-de-verificacao-2026"
/** The community the script makes: its own name, not interface text. */
const CLUBE = "Clube"
const { check, resumo } = verificador()
const marca = Date.now().toString(36)
let itens = [{ id: "1", title: `Antigo ${marca}` }]
let leituras = 0
const feed = http.createServer((_req, res) => {
  leituras += 1
  res.writeHead(200, { "content-type": "application/rss+xml" })
  res.end(`<rss><channel><title>Vila</title>${itens.map((i) => `<item><title>${i.title}</title><link>http://127.0.0.1:8873/${i.id}</link><guid>${i.id}</guid></item>`).join("")}</channel></rss>`)
})
await new Promise((r) => feed.listen(8873, "127.0.0.1", r))
const srv = await levantarServidor({ frente: 8871, servidor: 8872, etiqueta: "bots-desktop" })
const d = await abrirSecretaria({ rotulo: "desktop" })
const page = d.page
const listaNoPrincipal = () => page.evaluate(() => window.enclaveHost.localBots.list())
// The bot's status, in the Marketplace's own column ("Os meus bots", 12/2026).
const estadoDoBot = () => page.getByRole("complementary", { name: "Os meus bots e os avisos deles" }).getByRole("status").first().textContent({ timeout: 2_000 }).catch(() => null)
/** A bot's tile: the whole tile is the button (12/2026). */
const tile = (nome) => page.locator(".marketplace-panel:not([hidden])").getByRole("button", { name: nome, exact: true })
async function abrirMarketplace() {
  await page.getByRole("button", { name: "Marketplace", exact: true }).first().click()
  await page.getByRole("tab", { name: "Bots" }).click()
}

try {
  await criarConta(page, { nome: "Ana", frase: FRASE, servidor: srv.NOME, ficheiro: false })
  // The account file is a save dialog in the app: later, for this script.
  await page.getByRole("button", { name: "Fazer mais tarde" }).click({ timeout: 30_000 }).catch(() => {})
  await dentro(page)
  await criarCanal(page, CLUBE)

  // 1. All four bots can be added here.
  await abrirMarketplace()
  for (const nome of ["Feeds RSS", "GitHub", "Disponibilidade", "Boas-vindas e regras"]) {
    check(`app: o mosaico ${nome} abre a configuração`, (await tile(nome).count()) === 1)
  }
  await page.screenshot({ path: join(CAPTURAS, "desktop-marketplace.png") })

  // 2. The RSS bot, with the local feed.
  await tile("Feeds RSS").click()
  const dialogo = page.getByRole("dialog")
  await dialogo.getByLabel("Endereço do feed 1").fill("http://127.0.0.1:8873/feed.xml")
  await dialogo.getByLabel("Com que frequência ler o feed 1").selectOption("5")
  await dialogo.getByRole("button", { name: "Juntar o bot" }).click()
  await dialogo.waitFor({ state: "detached", timeout: 120_000 })
  // 12/2026: the person's session seats the bot at once. It never waits for a member.
  const vistos = new Set()
  const corre = await ate(async () => {
    const estado = await estadoDoBot()
    if (estado) vistos.add(estado)
    return estado === "A funcionar"
  }, 120_000, 200)
  check("app: o bot RSS está a funcionar", corre >= 0, `estado ${await estadoDoBot()}`)
  check("app: o bot nunca esteve à espera de entrar", ![...vistos].some((e) => e.startsWith("À espera")), JSON.stringify([...vistos]))
  check("app: o bot é membro do canal logo a seguir", (await listaNoPrincipal()).some((b) => b.bot === "rss" && b.status === "running"))
  check("app: o processo principal tem o bot a funcionar", (await listaNoPrincipal()).some((b) => b.bot === "rss" && b.status === "running"))
  await page.screenshot({ path: join(CAPTURAS, "desktop-bot-running.png") })
  // The first read (5 s after the start) is quiet: it marks the old item as seen.
  const leu = await ate(async () => leituras > 0, 60_000, 500)
  check("app: o bot lê o feed a partir do processo principal", leu >= 0, `${leituras} leituras`)
  await new Promise((r) => setTimeout(r, 2_000))

  // 3. Sign out: the bots stop before the vault locks.
  await page.getByRole("button", { name: "Configurações", exact: true }).first().click()
  await page.getByRole("button", { name: "Terminar sessão" }).first().click()
  await page.locator('.gate-card input[type="password"]').first().waitFor({ timeout: 30_000 })
  const parados = await listaNoPrincipal().catch(() => [])
  check("app: com a sessão terminada, nenhum bot corre no processo principal", !parados.some((b) => b.status === "running" || b.status === "starting"), JSON.stringify(parados.map((b) => b.status)))

  // 4. A new item comes out while Ana is away; she signs in, the bot starts with her and posts it.
  itens = [{ id: "2", title: `Estradas abertas ${marca}` }, ...itens]
  await page.locator('.gate-card input[type="password"]').first().fill(FRASE)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await dentro(page)
  await abrirMarketplace()
  const volta = await ate(async () => (await estadoDoBot()) === "A funcionar", 120_000, 500)
  check("app: ao entrar de novo, o bot arranca com a sessão", volta >= 0, `estado ${await estadoDoBot()}`)
  await page.getByRole("button", { name: "Comunidades", exact: true }).first().click()
  await page.getByText(CLUBE, { exact: true }).first().click().catch(() => {})
  const chegou = await ate(async () => (await page.locator("body").innerText()).includes(`Vila: Estradas abertas ${marca}`), 120_000, 500)
  check("app: o item novo chega à sala, publicado pelo bot", chegou >= 0, `${chegou} ms`)
  check("app: o item antigo nunca saiu", !(await page.locator("body").innerText()).includes(`Antigo ${marca}`))
  const erros = d.registo.filter((l) => l.startsWith("PAGEERROR"))
  check("app: sem erros de página", erros.length === 0, erros[0] ?? "")
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).split("\n")[0])
  console.log(`--- mostra: "${(await page.locator("body").innerText({ timeout: 2000 }).catch(() => "(fechado)")).replace(/\s+/g, " ").slice(0, 500)}"`)
}
await d.fechar()
srv.fechar()
feed.close()
process.exit(resumo() ? 0 : 1)
