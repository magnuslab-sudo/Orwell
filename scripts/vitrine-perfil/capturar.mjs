/**
 * Build the profile sandbox (`vitrine.tsx`) and capture the profile at 1280 and
 * 390 px, dark and light: another person's page (Posts and About) and your own
 * (Posts). With checks: no page error, no horizontal page scroll, no picture
 * cropped (each grid picture is drawn whole, in a box of its own ratio), tiles
 * do not overlap, 44 px targets on the phone, Fraunces comes from the app
 * itself, and no request leaves the machine.
 *
 *   node scripts/vitrine-perfil/capturar.mjs [pasta-de-saida] [--motores=chromium,webkit]
 */
import { build } from "esbuild"
import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { extname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, webkit } from "playwright"

const AQUI = fileURLToPath(new URL(".", import.meta.url))
const RAIZ = join(AQUI, "../..")
const SAIDA = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : join(RAIZ, ".verify-data", "vitrine-perfil")
const MOTORES = (process.argv.find((a) => a.startsWith("--motores="))?.split("=")[1] ?? "chromium").split(",")
const DIST = join(RAIZ, ".verify-data", "vitrine-perfil-dist")
mkdirSync(SAIDA, { recursive: true })
mkdirSync(DIST, { recursive: true })

await build({
  entryPoints: [join(AQUI, "vitrine.tsx")],
  bundle: true,
  outdir: DIST,
  format: "esm",
  jsx: "automatic",
  loader: { ".woff2": "file", ".woff": "file", ".png": "file", ".svg": "file", ".ttf": "file", ".mp3": "file", ".ogg": "file" },
  define: { "process.env.NODE_ENV": '"development"', "import.meta.env.DEV": "true" },
  logLevel: "warning",
  plugins: [
    {
      name: "vite-sufixos",
      setup(b) {
        b.onResolve({ filter: /\?(url|worker|raw|inline)$/ }, (a) => ({ path: a.path, namespace: "vazio" }))
        b.onLoad({ filter: /.*/, namespace: "vazio" }, () => ({ contents: "export default ''", loader: "js" }))
      },
    },
  ],
})
writeFileSync(
  join(DIST, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="vitrine.css"></head><body><div id="raiz" class="vitrine-raiz"></div><style>html,body,#raiz{height:100%;margin:0}#raiz>.vitrine,#raiz .vitrine>.main{height:100%}</style><script type="module" src="vitrine.js"></script></body></html>`,
)

const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" }
const servidor = createServer(async (pedido, resposta) => {
  const caminho = join(DIST, decodeURIComponent(new URL(pedido.url ?? "/", "http://x").pathname).replace(/^\/+/, "") || "index.html")
  try {
    const dados = await readFile(caminho.endsWith("/") ? join(caminho, "index.html") : caminho)
    resposta.writeHead(200, { "content-type": TIPOS[extname(caminho)] ?? "application/octet-stream" })
    resposta.end(dados)
  } catch {
    resposta.writeHead(404).end()
  }
})
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok))
const ORIGEM = `http://127.0.0.1:${servidor.address().port}`

const falhas = []
function verificar(descricao, condicao, extra = "") {
  console.log(`  ${condicao ? "ok  " : "FALHA"}  ${descricao}${extra ? `  ${extra}` : ""}`)
  if (!condicao) falhas.push(descricao)
}

const VISTAS = [
  { nome: "pessoa-publicacoes", pagina: "pessoa" },
  { nome: "pessoa-sobre", pagina: "pessoa", sobre: true },
  { nome: "proprio-publicacoes", pagina: "proprio" },
]

for (const nomeMotor of MOTORES) {
  const motor = nomeMotor === "webkit" ? webkit : chromium
  const browser = await motor.launch({ headless: true })
  for (const largura of [1280, 390]) {
    for (const tema of ["escuro", "claro"]) {
      const telemovel = largura < 840
      const ctx = await browser.newContext({
        viewport: { width: largura, height: telemovel ? 844 : 900 },
        deviceScaleFactor: telemovel ? 3 : 1,
        isMobile: telemovel && nomeMotor === "chromium",
        hasTouch: telemovel,
        colorScheme: tema === "claro" ? "light" : "dark",
      })
      for (const vista of VISTAS) {
        const page = await ctx.newPage()
        const erros = []
        const fora = []
        page.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)))
        page.on("request", (r) => {
          const url = r.url()
          if (!url.startsWith(ORIGEM) && !url.startsWith("data:") && !url.startsWith("blob:")) fora.push(url.slice(0, 80))
        })
        await page.goto(`${ORIGEM}/index.html?tema=${tema}&pagina=${vista.pagina}&lingua=en`)
        await page.waitForTimeout(700)
        if (vista.sobre) {
          // The second tab is About (Posts, About), in any language.
          await page.getByRole("tab").nth(1).click()
          await page.waitForTimeout(300)
        }
        await page.evaluate(() => document.fonts.ready)
        const nome = `${nomeMotor}-${largura}-${tema}-${vista.nome}`
        await page.screenshot({ path: join(SAIDA, `${nome}.png`), fullPage: false })
        // The whole scroll of the profile, for review.
        const corpo = page.locator(".profile-scroll").first()
        const altura = await corpo.evaluate((el) => el.scrollHeight)
        await page.setViewportSize({ width: largura, height: Math.min(altura + 120, 4000) })
        await page.waitForTimeout(300)
        await page.screenshot({ path: join(SAIDA, `${nome}-inteiro.png`), fullPage: true })
        await page.setViewportSize({ width: largura, height: telemovel ? 844 : 900 })
        const medida = await page.evaluate(() => {
          const raiz = document.documentElement
          const RMIN = 9 / 16
          const RMAX = 21 / 9
          const caixa = (r) => Math.min(RMAX, Math.max(RMIN, r))
          const cortadas = []
          for (const img of document.querySelectorAll(".filas-do-perfil .post-tile > img")) {
            const c = img.getBoundingClientRect()
            if (!img.naturalWidth || c.width < 2) continue
            const natural = img.naturalWidth / img.naturalHeight
            const estilo = getComputedStyle(img)
            if (estilo.objectFit !== "contain") cortadas.push(`object-fit ${estilo.objectFit}`)
            const tile = img.parentElement.getBoundingClientRect()
            const r = tile.width / tile.height
            if (Math.abs(r - caixa(natural)) / caixa(natural) > 0.03) cortadas.push(`caixa ${r.toFixed(2)} vs ${caixa(natural).toFixed(2)}`)
          }
          const ladrilhos = [...document.querySelectorAll(".filas-do-perfil .fila-celula")].map((el) => el.getBoundingClientRect())
          let sobrepostos = 0
          for (let i = 0; i < ladrilhos.length; i++)
            for (let j = i + 1; j < ladrilhos.length; j++) {
              const a = ladrilhos[i]
              const b = ladrilhos[j]
              if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) sobrepostos++
            }
          const pequenos = [...document.querySelectorAll(".perfil-botoes button, .perfil-separador, .post-tile-abrir")]
            .map((el) => el.getBoundingClientRect())
            .filter((c) => c.width > 0 && Math.min(c.width, c.height) < 44).length
          const formas = [...document.querySelectorAll(".texto-ladrilho")].map((el) => el.dataset.forma)
          const serifa = document.fonts.check('600 24px "Fraunces Variable"')
          const serifaCarregada = [...document.fonts].some((f) => f.family.includes("Fraunces") && f.status === "loaded")
          return { transborda: raiz.scrollWidth - raiz.clientWidth, cortadas, sobrepostos, pequenos, formas, serifa, serifaCarregada }
        })
        verificar(`${nome}: sem erros na página`, erros.length === 0, erros.join(" | "))
        verificar(`${nome}: nenhum pedido sai da máquina`, fora.length === 0, fora.join(" "))
        verificar(`${nome}: a página não rola de lado`, medida.transborda <= 0, `(${medida.transborda})`)
        verificar(`${nome}: nenhuma imagem cortada`, medida.cortadas.length === 0, medida.cortadas.join("; "))
        verificar(`${nome}: ladrilhos sem sobreposição`, medida.sobrepostos === 0, `(${medida.sobrepostos})`)
        if (telemovel) verificar(`${nome}: alvos de toque com 44 px`, medida.pequenos === 0, `(${medida.pequenos})`)
        if (!vista.sobre) verificar(`${nome}: as quatro formas de texto`, ["curta", "nota", "longa", "simples"].every((f) => medida.formas.includes(f)), medida.formas.join(","))
        verificar(`${nome}: Fraunces carregada da própria app`, medida.serifaCarregada, `check=${medida.serifa}`)
        await page.close()
      }
      await ctx.close()
    }
  }
  await browser.close()
}
servidor.close()
console.log(falhas.length === 0 ? "\nTUDO OK" : `\n${falhas.length} FALHA(S)`)
process.exit(falhas.length === 0 ? 0 : 1)
