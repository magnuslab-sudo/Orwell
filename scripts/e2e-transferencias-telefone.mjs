/**
 * The phone install steps on the downloads page (`#phone`, 09/12/2026, moved from the homepage),
 * at 390 px on WebKit (iPhone 13) and Chromium (Pixel 7), dark and light, English and Portuguese;
 * and on a 1280 px computer, with and without JavaScript. The page has the Linux files, and a
 * second one does not: Linux first for a Linux computer, never for ChromeOS, Android or a page
 * where Linux is "Coming soon".
 *
 * The page is written by `scripts/pagina-de-transferencias.mjs` against the real site build
 * (`apps/site/dist/assets`: the stylesheets and the one script it asks for) and served with the
 * production policy (the page's own CSP meta, and the same header), so a blocked inline style or
 * script shows as a console error here. Each case checks: no sideways scroll, nothing wider than
 * the screen, the button at least 44 px tall, text at least 12 px, two ordered lists, the
 * visitor's phone first (iPhone first without it), "Your phone" only on that phone's steps, and
 * the one-line item's link landing on `#phone`.
 *
 *   npm run build -w @enclave/site && node scripts/e2e-transferencias-telefone.mjs
 */
import { createServer } from "node:http"
import { readFile, readdir } from "node:fs/promises"
import { extname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, devices, webkit } from "playwright"
import { CAMINHOS, paginaDeTransferencias } from "./pagina-de-transferencias.mjs"

const RAIZ = fileURLToPath(new URL("..", import.meta.url))
const ASSETS = join(RAIZ, "apps/site/dist/assets")
const PORTA = Number(process.env.E2E_PORTA ?? 8851)
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const assets = await readdir(ASSETS)
const folha = assets.find((n) => /^estilo-[\w-]+\.css$/.test(n))
const guiao = assets.find((n) => /^telefone-[\w-]+\.js$/.test(n))
const folhaDoTelefone = assets.find((n) => /^telefone-[\w-]+\.css$/.test(n))
if (!folha || !guiao || !folhaDoTelefone) {
  console.error("Falta o site construído: npm run build -w @enclave/site")
  process.exit(2)
}
const fonte = await readFile(join(RAIZ, "apps/site/index.html"), "utf8")
const simbolo = (id) => {
  const abre = fonte.indexOf(`<symbol id="${id}"`)
  return abre < 0 ? "" : fonte.slice(abre, fonte.indexOf("</symbol>", abre) + "</symbol>".length)
}
const dados = {
  versao: "1.4.11",
  versaoCurta: "1.4",
  nomeDaVersao: "Verbum",
  folha,
  guiao,
  folhaDoTelefone,
  simbolos: ["i-marca", "i-secretaria", "i-browser", "i-escudo"].map(simbolo).join("\n"),
  ficheiros: [
    { nome: "Orwell-1.4.11-macos-universal.dmg", sistema: "macOS", bytes: 230 * 1024 * 1024, soma: "a".repeat(64) },
    { nome: "Orwell-1.4.11-windows-x64.exe", sistema: "Windows", bytes: 114 * 1024 * 1024, soma: "b".repeat(64) },
    { nome: "Orwell-1.4.11-linux-x86_64.AppImage", sistema: "Linux", formato: "AppImage", bytes: 130 * 1024 * 1024, soma: "c".repeat(64) },
    { nome: "Orwell-1.4.11-linux-amd64.deb", sistema: "Linux", formato: "deb", bytes: 95 * 1024 * 1024, soma: "d".repeat(64) },
  ],
}
const PAGINAS = { [CAMINHOS.en]: paginaDeTransferencias("en", dados), [CAMINHOS.pt]: paginaDeTransferencias("pt", dados) }
/** The same page of a version without Linux files. */
const SEM_LINUX = "/sem-linux/"
PAGINAS[SEM_LINUX] = paginaDeTransferencias("en", { ...dados, ficheiros: dados.ficheiros.filter((f) => f.sistema !== "Linux") })
const TIPOS = { ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" }

const servidor = createServer(async (pedido, resposta) => {
  const caminho = new URL(pedido.url ?? "/", "http://x").pathname
  const cabecalhos = { "content-security-policy": CSP }
  if (PAGINAS[caminho]) return void resposta.writeHead(200, { ...cabecalhos, "content-type": "text/html; charset=utf-8" }).end(PAGINAS[caminho])
  if (caminho.startsWith("/assets/")) {
    const nome = caminho.slice("/assets/".length)
    if (!assets.includes(nome)) return void resposta.writeHead(404).end()
    return void resposta.writeHead(200, { ...cabecalhos, "content-type": TIPOS[extname(nome)] ?? "application/octet-stream" }).end(await readFile(join(ASSETS, nome)))
  }
  resposta.writeHead(404).end()
})
await new Promise((resolve) => servidor.listen(PORTA, "127.0.0.1", resolve))
const BASE = `http://127.0.0.1:${PORTA}`

let falhas = 0
let total = 0
const check = (nome, ok, detalhe = "") => {
  total += 1
  if (!ok) falhas += 1
  console.log(`  ${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? `  (${detalhe})` : ""}`)
}

async function medir(page) {
  return page.evaluate(() => {
    const largura = window.innerWidth
    const seccao = document.querySelector("#phone")
    const caixa = (el) => el.getBoundingClientRect()
    const largos = [...document.querySelectorAll("body *")].filter((el) => {
      const r = caixa(el)
      return r.width > 0 && (r.right > largura + 1 || r.left < -1)
    })
    const textos = [...(seccao?.querySelectorAll("li, p, h2, h3, a, b, span") ?? [])].filter((el) => el.textContent?.trim())
    const miudos = textos.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
    const botao = seccao?.querySelector("a.telefone-botao")
    const ios = document.querySelector("#telefone-ios")
    const android = document.querySelector("#telefone-android")
    const visivel = (el) => !!el && getComputedStyle(el).display !== "none"
    return {
      rolagem: document.documentElement.scrollWidth - largura,
      largos: largos.slice(0, 3).map((el) => `${el.tagName}.${el.className}`),
      miudos: miudos.slice(0, 3).map((el) => `${el.tagName} ${getComputedStyle(el).fontSize}`),
      botao: botao ? caixa(botao).height : 0,
      listas: seccao?.querySelectorAll("ol").length ?? 0,
      iosY: ios ? caixa(ios).top : -1,
      androidY: android ? caixa(android).top : -1,
      teuIos: visivel(ios?.querySelector(".telefone-teu")),
      teuAndroid: visivel(android?.querySelector(".telefone-teu")),
      telefone: document.documentElement.dataset.telefone ?? null,
    }
  })
}

const CASOS = [
  { motor: webkit, nome: "webkit", aparelho: "iPhone 13", primeiro: "ios" },
  { motor: chromium, nome: "chromium", aparelho: "Pixel 7", primeiro: "android" },
]

for (const caso of CASOS) {
  const browser = await caso.motor.launch()
  try {
    for (const tema of ["dark", "light"]) {
      for (const [lingua, caminho] of Object.entries(CAMINHOS)) {
        const rotulo = `${caso.nome} ${tema} ${lingua}`
        console.log(`\n=== ${rotulo} (${caso.aparelho}) ===`)
        const ctx = await browser.newContext({ ...devices[caso.aparelho], colorScheme: tema })
        const page = await ctx.newPage()
        const erros = []
        // The page's meta policy names `frame-ancestors`, which a meta cannot carry (the Caddy
        // header does): browsers say so, and it is not a violation. Anything else counts.
        page.on("console", (m) => m.type() === "error" && !/frame-ancestors' is ignored/.test(m.text()) && erros.push(m.text()))
        page.on("pageerror", (e) => erros.push(String(e)))
        await page.goto(`${BASE}${caminho}`, { waitUntil: "load" })
        await page.locator("#phone").scrollIntoViewIfNeeded()
        const m = await medir(page)
        check(`${rotulo}: sem rolagem para o lado e nada mais largo do que o ecrã`, m.rolagem <= 0 && m.largos.length === 0, m.largos.join(", "))
        check(`${rotulo}: o botão tem pelo menos 44 px`, m.botao >= 44, String(m.botao))
        check(`${rotulo}: texto com pelo menos 12 px`, m.miudos.length === 0, m.miudos.join(", "))
        check(`${rotulo}: duas listas ordenadas`, m.listas === 2)
        const primeiro = m.iosY < m.androidY ? "ios" : "android"
        check(`${rotulo}: os passos deste telemóvel primeiro`, m.telefone === caso.primeiro && primeiro === caso.primeiro, `${m.telefone} ${primeiro}`)
        check(`${rotulo}: "o teu telemóvel" só nesses passos`, caso.primeiro === "ios" ? m.teuIos && !m.teuAndroid : m.teuAndroid && !m.teuIos)
        // The one-line item's link lands on the section.
        await page.goto(`${BASE}${caminho}`, { waitUntil: "load" })
        await page.locator('.caminhos a[href="#phone"]').click()
        const naSeccao = await page.evaluate(() => location.hash === "#phone" && Math.abs(document.querySelector("#phone").getBoundingClientRect().top) < 120)
        check(`${rotulo}: o atalho da linha "Android e iOS" chega a #phone`, naSeccao)
        check(`${rotulo}: nenhum erro na consola (CSP incluída)`, erros.length === 0, erros.slice(0, 2).join(" | "))
        // After the check: a screenshot makes Playwright add a stylesheet of its own, which the policy refuses.
        await page.screenshot({ path: join(RAIZ, "capturas", `transferencias-telefone-${caso.nome}-${tema}-${lingua}.png`), fullPage: true }).catch(() => {})
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
  }
}

// A computer, with and without the script: iPhone first, no "Your phone".
{
  const browser = await chromium.launch()
  try {
    for (const js of [true, false]) {
      const rotulo = `chromium 1280 ${js ? "com" : "sem"} guião`
      console.log(`\n=== ${rotulo} ===`)
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, javaScriptEnabled: js })
      const page = await ctx.newPage()
      await page.goto(`${BASE}${CAMINHOS.en}`, { waitUntil: "load" })
      const m = await medir(page)
      check(`${rotulo}: sem rolagem para o lado`, m.rolagem <= 0)
      check(`${rotulo}: iPhone primeiro, sem "o teu telemóvel"`, m.iosY <= m.androidY && !m.teuIos && !m.teuAndroid, `${m.iosY} ${m.androidY}`)
      check(`${rotulo}: duas listas e o botão`, m.listas === 2 && m.botao >= 44)
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
}

// Linux first for a Linux computer, and only for one, on a page that has the files.
{
  const X11 = (que) => `Mozilla/5.0 (X11; ${que}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36`
  const POSES = [
    ["Linux", X11("Linux x86_64"), "Linux", "Linux x86_64", CAMINHOS.en, "linux", "instalador-linux"],
    ["Linux, page without the files", X11("Linux x86_64"), "Linux", "Linux x86_64", SEM_LINUX, "linux", "instalador-macos"],
    ["ChromeOS", X11("CrOS x86_64 14541.0.0"), "Chrome OS", "Linux x86_64", CAMINHOS.en, null, "instalador-macos"],
    ["Android, desktop site", X11("Linux x86_64"), "Linux", "Linux armv81", CAMINHOS.en, null, "instalador-macos"],
  ]
  const browser = await chromium.launch()
  try {
    for (const largura of [1280, 390]) {
      for (const [nome, userAgent, plataforma, maquina, caminho, sistema, primeiro] of POSES) {
        const rotulo = `${nome} ${largura}`
        console.log(`\n=== ${rotulo} ===`)
        const ctx = await browser.newContext({ viewport: { width: largura, height: 900 }, userAgent })
        await ctx.addInitScript(
          ([p, m]) => {
            Object.defineProperty(navigator, "userAgentData", { get: () => ({ platform: p, mobile: false }) })
            Object.defineProperty(navigator, "platform", { get: () => m })
          },
          [plataforma, maquina],
        )
        const page = await ctx.newPage()
        await page.goto(`${BASE}${caminho}`, { waitUntil: "load" })
        const m = await medir(page)
        const visto = await page.evaluate(() => {
          const itens = [...document.querySelectorAll(".instalador")].map((el) => ({ classe: el.classList[1], r: el.getBoundingClientRect() }))
          itens.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
          return { sistema: document.documentElement.dataset.sistema ?? null, primeiro: itens[0]?.classe }
        })
        check(`${rotulo}: o sistema e o primeiro da lista`, visto.sistema === sistema && visto.primeiro === primeiro, `${visto.sistema} ${visto.primeiro}`)
        check(`${rotulo}: sem rolagem para o lado e nada mais largo do que o ecrã`, m.rolagem <= 0 && m.largos.length === 0, m.largos.join(", "))
        await page.screenshot({ path: join(RAIZ, "capturas", `transferencias-${nome.replace(/\W+/g, "-").toLowerCase()}-${largura}.png`), fullPage: true }).catch(() => {})
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
  }
}

servidor.close()
console.log(`\n${total - falhas}/${total} verificações passaram`)
process.exit(falhas === 0 ? 0 : 1)
