/**
 * Tickets as the founder of a normal community, in the real web app (12/2026).
 *
 * Reported on production 1.4.8: an admin cannot open a ticket, the app says
 * "not a member of this channel" (Erro 301). This plays the path a founder takes:
 * a new account, a new community, a Tickets room made from the channel menu, and
 * "Open ticket" with a subject. It passes when the ticket is on the board and no
 * error was shown.
 *
 *   node scripts/e2e-tickets-admin.mjs           (needs `npm run build` first)
 *
 * All local and disposable: its own homeserver in a temp folder, a front end on 8482.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { tmpdir } from "node:os"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { criarConta } from "./conta.mjs"
import { appAberta } from "./separadores.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const DIST = join(RAIZ, "apps/web/dist")
const SERVIDOR_JS = join(RAIZ, "apps/server/dist/main.js")
const CAPTURAS = join(RAIZ, "capturas")
const PORTA_DA_FRENTE = Number(process.env.E2E_PORTA_DA_FRENTE ?? 8482)
const PORTA_DO_SERVIDOR = Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8483)
const NOME = `localhost:${PORTA_DA_FRENTE}`
const APP = `http://${NOME}/app/?lingua=pt`
const FRASE = "frase-de-verificacao-2026"

const results = []
function check(nome, ok, detalhe = "") {
  results.push(Boolean(ok))
  console.log(`${ok ? "  ok  " : " FALHA"} ${nome}${detalhe ? `  (${detalhe})` : ""}`)
}

for (const [o_que, caminho] of [["a web construída", join(DIST, "index.html")], ["o servidor construído", SERVIDOR_JS]]) {
  if (!existsSync(caminho)) {
    console.error(`Falta ${o_que}: ${caminho}. Corre \`npm run build\` primeiro.`)
    process.exit(2)
  }
}

async function portaLivre(porta) {
  return new Promise((resolve) => {
    const sonda = net.createServer()
    sonda.once("error", () => resolve(false))
    sonda.once("listening", () => sonda.close(() => resolve(true)))
    sonda.listen(porta, "127.0.0.1")
  })
}
for (const porta of [PORTA_DA_FRENTE, PORTA_DO_SERVIDOR]) {
  if (!(await portaLivre(porta))) {
    console.error(`A porta ${porta} já tem dono. Este guião não mata processos de ninguém: liberta-a e volta a correr.`)
    process.exit(2)
  }
}

// --- the homeserver, disposable -----------------------------------------------
const dados = mkdtempSync(join(tmpdir(), "orwell-e2e-tickets-admin-"))
const servidor = spawn(process.execPath, [SERVIDOR_JS], {
  env: {
    ...process.env,
    ENCLAVE_DATA_DIR: dados,
    ENCLAVE_SERVER_NAME: NOME,
    ENCLAVE_BIND_HOST: "127.0.0.1",
    ENCLAVE_BIND_PORT: String(PORTA_DO_SERVIDOR),
    ENCLAVE_COMMUNITY_MODE: "true",
  },
  stdio: ["ignore", "pipe", "pipe"],
})
let registoDoServidor = ""
servidor.stdout.on("data", (bocado) => (registoDoServidor += bocado))
servidor.stderr.on("data", (bocado) => (registoDoServidor += bocado))

// --- The frontend that acts as Caddy. ----------------------------------------
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json", ".wasm": "application/wasm" }
const frente = http.createServer((pedido, resposta) => {
  const caminho = (pedido.url ?? "/").split("?")[0]
  if (caminho.startsWith("/app")) {
    const relativo = normalize(decodeURIComponent(caminho.slice("/app".length))).replace(/^(\.\.[/\\])+/, "")
    let ficheiro = join(DIST, relativo)
    if (!ficheiro.startsWith(DIST) || !existsSync(ficheiro) || statSync(ficheiro).isDirectory()) ficheiro = join(DIST, "index.html")
    resposta.writeHead(200, { "content-type": TIPOS[extname(ficheiro)] ?? "application/octet-stream", "cache-control": "no-cache" })
    resposta.end(readFileSync(ficheiro))
    return
  }
  const adiante = http.request({ host: "127.0.0.1", port: PORTA_DO_SERVIDOR, path: pedido.url, method: pedido.method, headers: pedido.headers }, (vinda) => {
    resposta.writeHead(vinda.statusCode ?? 502, vinda.headers)
    vinda.pipe(resposta)
  })
  adiante.on("error", () => {
    resposta.writeHead(502)
    resposta.end()
  })
  pedido.pipe(adiante)
})
frente.on("upgrade", (pedido, socket, cabeca) => {
  const destino = net.connect(PORTA_DO_SERVIDOR, "127.0.0.1", () => {
    const linhas = [`${pedido.method} ${pedido.url} HTTP/${pedido.httpVersion}`]
    for (let i = 0; i < pedido.rawHeaders.length; i += 2) linhas.push(`${pedido.rawHeaders[i]}: ${pedido.rawHeaders[i + 1]}`)
    destino.write(`${linhas.join("\r\n")}\r\n\r\n`)
    if (cabeca.length) destino.write(cabeca)
    socket.pipe(destino).pipe(socket)
  })
  destino.on("error", () => socket.destroy())
  socket.on("error", () => destino.destroy())
})
await new Promise((resolve) => frente.listen(PORTA_DA_FRENTE, "127.0.0.1", resolve))

async function servidorDePe() {
  for (let volta = 0; volta < 60; volta++) {
    const ok = await new Promise((resolve) => {
      const sonda = net.connect(PORTA_DO_SERVIDOR, "127.0.0.1", () => {
        sonda.destroy()
        resolve(true)
      })
      sonda.on("error", () => resolve(false))
    })
    if (ok) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

let browser
async function arrumar(codigoDeSaida) {
  await browser?.close().catch(() => {})
  frente.close()
  servidor.kill()
  rmSync(dados, { recursive: true, force: true })
  process.exit(codigoDeSaida)
}

if (!(await servidorDePe())) {
  console.error("O homeserver não arrancou:\n" + registoDoServidor.slice(-2000))
  await arrumar(2)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const dentro = (page) => appAberta(page, 90_000)

let passo = 0
async function retratar(page, nome) {
  passo += 1
  const ficheiro = join(CAPTURAS, `telemovel-${String(passo).padStart(2, "0")}-${nome}.png`)
  await page.screenshot({ path: ficheiro })
  console.log(`  ..  captura: ${ficheiro}`)
  return ficheiro
}


const PRIVADA = process.env.PRIVADA === "1"
const linhaDoCanal = (page, nome) => page.locator(".channel-row", { has: page.locator(`.channel-name[title="${nome}"]`) }).first()

mkdirSync(CAPTURAS, { recursive: true })
try {
  browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ locale: "pt-PT", viewport: { width: 1280, height: 860 } })
  const erros = []
  const page = await ctx.newPage()
  page.on("pageerror", (erro) => erros.push(erro.message))
  await page.goto(APP, { waitUntil: "domcontentloaded" })
  await criarConta(page, { nome: "Fundadora", frase: FRASE, servidor: NOME })
  await dentro(page)
  check("a conta abre", true)

  await page.getByRole("button", { name: "Criar comunidade" }).first().click()
  await page.locator("form.prompt input").first().fill("oficina")
  await page.locator("form.prompt button.primary").first().click()
  await page.locator("h1, .topbar-comunidade").filter({ hasText: /^oficina$/ }).first().waitFor({ timeout: 30_000 })
  check("a comunidade oficina existe", true)

  await linhaDoCanal(page, "oficina").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Nova sala" }).click()
  await page.locator(".sheet input").first().fill("suporte")
  await page.locator(".sheet").getByRole("button", { name: "Tickets", exact: true }).click()
  // PRIVADA=1: the "Private room" switch on, as an admin who wants a staff-only desk would.
  if (PRIVADA) await page.locator(".sheet").getByRole("switch", { name: "Sala privada" }).click()
  await page.locator(".sheet-actions button.primary").first().click()
  await page.locator(`.room-tree .room-name:text-is("suporte")`).first().waitFor({ timeout: 30_000 })
  await page.locator(`.room-tree .room-name:text-is("suporte")`).first().click()
  await page.locator("section.tickets").first().waitFor({ timeout: 30_000 })
  check("a sala suporte abre como quadro de tickets", true)
  await page.screenshot({ path: join(CAPTURAS, "tickets-admin-1-quadro.png") })

  await page.locator("section.tickets").getByRole("button", { name: "Abrir ticket" }).first().click()
  await page.locator("form.tickets-new input").fill("A impressora não imprime")
  await page.locator("form.tickets-new button[type=submit]").click()
  let visto = false
  for (let i = 0; i < 40 && !visto; i++) {
    visto = (await page.locator("section.tickets").getByText("A impressora não imprime").count()) > 0
    if (!visto) await wait(500)
  }
  const texto = await page.locator("body").innerText()
  const erro301 = /Erro 301|não és membro|not a member/i.test(texto)
  await page.screenshot({ path: join(CAPTURAS, "tickets-admin-2-depois.png") })
  check("o ticket aparece no quadro", visto)
  check("nenhum Erro 301 no ecrã", !erro301, erro301 ? (texto.match(/.*(Erro 301|membro).*/i)?.[0] ?? "") : "")
  check("nenhum erro de página", erros.length === 0, erros[0] ?? "")
} catch (erro) {
  check("o guião chegou ao fim", false, String(erro?.message ?? erro).slice(0, 300))
}
const falhas = results.filter((ok) => !ok).length
console.log(`\n${results.length - falhas}/${results.length} verificações passaram`)
await arrumar(falhas === 0 ? 0 : 1)
