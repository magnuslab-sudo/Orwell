/**
 * Build the feed sandbox (`vitrine.tsx`) and capture each view at 1280 and
 * 390 px, dark and light, with checks: no horizontal page scroll, no media
 * cropped (every feed picture keeps its natural ratio), tiles do not overlap.
 *
 *   node scripts/vitrine-feed/capturar.mjs [pasta-de-saida] [--motores=chromium,webkit]
 *
 * Local only: a static page from a temporary folder, nothing on the network.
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
const SAIDA = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : join(RAIZ, ".verify-data", "vitrine-feed")
const MOTORES = (process.argv.find((a) => a.startsWith("--motores="))?.split("=")[1] ?? "chromium").split(",")
const VISTAS = (process.argv.find((a) => a.startsWith("--vistas="))?.split("=")[1] ?? "foco,grelha,lista").split(",")
const DIST = join(RAIZ, ".verify-data", "vitrine-feed-dist")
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
      // Vite-only imports (`?url`, `?worker`, `?raw`): the sandbox never runs that code.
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
const BASE = `http://127.0.0.1:${servidor.address().port}/index.html`

const falhas = []
function verificar(descricao, condicao, extra = "") {
  console.log(`  ${condicao ? "ok  " : "FALHA"}  ${descricao}${extra ? `  ${extra}` : ""}`)
  if (!condicao) falhas.push(descricao)
}

for (const nomeMotor of MOTORES) {
  const motor = nomeMotor === "webkit" ? webkit : chromium
  const browser = await motor.launch({ headless: true })
  for (const largura of [1280, 390]) {
    for (const tema of ["escuro", "claro"]) {
      const telemovel = largura < 840
      const ctx = await browser.newContext({
        viewport: { width: largura, height: telemovel ? 844 : 800 },
        deviceScaleFactor: telemovel ? 3 : 1,
        isMobile: telemovel && nomeMotor === "chromium",
        hasTouch: telemovel,
        colorScheme: tema === "claro" ? "light" : "dark",
      })
      for (const vista of telemovel ? ["telemovel"] : VISTAS) {
        const page = await ctx.newPage()
        const erros = []
        page.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)))
        await page.goto(`${BASE}?tema=${tema}&vista=${telemovel ? "foco" : vista}&lingua=en`)
        await page.waitForTimeout(900)
        const nome = `${nomeMotor}-${largura}-${tema}-${vista}`
        await page.screenshot({ path: join(SAIDA, `${nome}.png`) })
        const medida = await page.evaluate(() => {
          const raiz = document.documentElement
          const cortadas = []
          for (const img of document.querySelectorAll(".feed img")) {
            if (img.closest(".avatar, .faixa-de-amigos, .message-avatar")) continue
            const estilo = getComputedStyle(img)
            const caixa = img.getBoundingClientRect()
            if (caixa.width < 2 || caixa.height < 2 || !img.naturalWidth) continue
            const natural = img.naturalWidth / img.naturalHeight
            // The drawn content box: object-fit contain keeps the ratio inside the box.
            if (estilo.objectFit === "cover" || estilo.objectFit === "fill") {
              const caixaRatio = caixa.width / caixa.height
              if (Math.abs(caixaRatio - natural) / natural > 0.02) cortadas.push(`${img.alt || img.src.slice(0, 30)} ${estilo.objectFit} ${caixaRatio.toFixed(2)}≠${natural.toFixed(2)}`)
            }
          }
          const ladrilhos = [...document.querySelectorAll("[data-ladrilho]")].map((el) => el.getBoundingClientRect())
          let sobrepostos = 0
          for (let i = 0; i < ladrilhos.length; i++)
            for (let j = i + 1; j < ladrilhos.length; j++) {
              const a = ladrilhos[i]
              const b = ladrilhos[j]
              if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) sobrepostos++
            }
          // Touch targets on the phone: the card actions, chips and the strip.
          const pequenos = [...document.querySelectorAll(".cartao-accao, .cartao-ficha, .faixa-item")]
            .map((el) => el.getBoundingClientRect())
            .filter((c) => c.width > 0 && Math.min(c.width, c.height) < 44).length
          return { transborda: raiz.scrollWidth - raiz.clientWidth, cortadas, sobrepostos, pequenos }
        })
        verificar(`${nome}: sem erros na página`, erros.length === 0, erros.join(" | "))
        verificar(`${nome}: a página não rola de lado`, medida.transborda <= 0, `(${medida.transborda})`)
        verificar(`${nome}: nenhuma imagem cortada`, medida.cortadas.length === 0, medida.cortadas.join("; "))
        verificar(`${nome}: ladrilhos sem sobreposição`, medida.sobrepostos === 0, `(${medida.sobrepostos})`)
        if (telemovel) verificar(`${nome}: alvos de toque com 44 px`, medida.pequenos === 0, `(${medida.pequenos})`)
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
