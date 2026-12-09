/**
 * A real phone video through the upload compressor, in Chromium (Google
 * Chrome when installed) and WebKit: a MOV as an iPhone wrote it (HEVC 10-bit
 * `hvc1`, HLG, AAC, a metadata track). The synthetic proof
 * (`provar-compressao.mjs`) makes its own H.264 sample; this one takes the file
 * the camera made, which nobody can generate here.
 *
 * Checks, per engine: the compressor answers (never hangs or throws an
 * unknown error); when the engine can decode HEVC it re-encodes to H.264 up to
 * 1920 px, smaller, and the result plays; when it cannot, the original goes
 * with a stated reason (the notice explains it) and the composer still sends.
 *
 * Local only: the sample is served from 127.0.0.1.
 *
 *   node scripts/provar-compressao-iphone.mjs <ficheiro.mov>
 */
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join, resolve } from "node:path"
import { build } from "esbuild"
import { chromium, webkit } from "playwright"
import { comLingua } from "./ambiente.mjs"

const RAIZ = resolve(import.meta.dirname, "..")
const SAIDA = join(RAIZ, ".verify-data", "prova-compressao-iphone")
const AMOSTRA = process.argv[2] ? resolve(process.argv[2]) : null
if (!AMOSTRA) {
  console.error("usage: node scripts/provar-compressao-iphone.mjs <file.mov>")
  process.exit(2)
}
mkdirSync(SAIDA, { recursive: true })

await build({
  entryPoints: { pagina: join(RAIZ, "scripts/provar-compressao/iphone.ts"), worker: join(RAIZ, "packages/ui/src/lib/compressao/worker.ts") },
  outdir: SAIDA,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  logLevel: "warning",
  plugins: [
    {
      name: "so-vite",
      setup(b) {
        b.onResolve({ filter: /\?(url|worker|raw)$/ }, (a) => ({ path: a.path, namespace: "so-vite" }))
        b.onLoad({ filter: /.*/, namespace: "so-vite" }, () => ({ contents: "export default ''", loader: "js" }))
      },
    },
  ],
})
writeFileSync(join(SAIDA, "index.html"), '<!doctype html><meta charset="utf-8"><title>iphone</title><script type="module" src="/pagina.js"></script>')

const servidor = createServer((pedido, resposta) => {
  const caminho = (pedido.url ?? "/").split("?")[0]
  if (caminho === "/amostra.mov") {
    resposta.writeHead(200, { "content-type": "video/quicktime", "content-length": statSync(AMOSTRA).size })
    createReadStream(AMOSTRA).pipe(resposta)
    return
  }
  const ficheiro = join(SAIDA, (caminho === "/" ? "/index.html" : caminho).replace(/\.\./g, ""))
  let corpo
  try {
    corpo = readFileSync(ficheiro)
  } catch {
    resposta.writeHead(404).end()
    return
  }
  resposta.writeHead(200, { "content-type": ficheiro.endsWith(".js") ? "text/javascript" : "text/html" })
  resposta.end(corpo)
})
await new Promise((r) => servidor.listen(0, "127.0.0.1", r))
const ENDERECO = comLingua(`http://127.0.0.1:${servidor.address().port}/`)

const falhas = []
const verificar = (motor, descricao, condicao, extra = "") => {
  console.log(`  ${condicao ? "ok  " : "FALHA"}  [${motor}] ${descricao}${extra ? `  ${extra}` : ""}`)
  if (!condicao) falhas.push(`${motor}: ${descricao}`)
}

async function correrEm(nome, tipo, opcoes) {
  let browser
  try {
    browser = await tipo.launch({ headless: true, ...opcoes })
  } catch (erro) {
    console.log(`  (${nome} unavailable: ${String(erro.message).split("\n")[0]})`)
    return null
  }
  try {
    const page = await browser.newPage()
    await page.goto(ENDERECO)
    await page.waitForFunction(() => "prova" in globalThis)
    return await page.evaluate((motor) => globalThis.prova.correr(motor, "/amostra.mov"), nome)
  } finally {
    await browser.close()
  }
}

const resultados = [(await correrEm("chromium", chromium, { channel: "chrome" })) ?? (await correrEm("chromium", chromium, {})), await correrEm("webkit", webkit, {})]
servidor.close()

for (const r of resultados.filter(Boolean)) {
  const m = r.motor
  console.log(`\n${m}: ${r.userAgent}\n${JSON.stringify(r, null, 2)}`)
  // Rule of 08/12/2026: the original never goes with its metadata. A refusal with the stable error is allowed.
  if (r.erro) {
    verificar(m, "recusado só com o erro estável", r.erro === "this video cannot be sent safely", r.erro)
    continue
  }
  verificar(m, "a saída não leva a localização", r.localizacaoNaSaida === false, `origem: ${r.localizacaoNaOrigem}`)
  if (r.recoded) {
    const video = Array.isArray(r.pistas) ? r.pistas.find((p) => p.tipo === "video") : null
    verificar(m, "recodificado em H.264, mais pequeno", String(video?.codec).startsWith("avc1") && r.depois < r.antes, `${r.antes} -> ${r.depois} em ${r.segundos} s`)
    verificar(m, "até 1920 px", Math.max(...r.tamanho) <= 1920, String(r.tamanho))
    verificar(m, "progresso até 1", r.ultimoProgresso === 1)
    verificar(m, "o resultado toca", typeof r.toca === "object" && r.toca.avancou === true, JSON.stringify(r.toca))
  } else {
    // The container must be read: "container" means the file went as is, metadata included.
    verificar(m, "sem descodificar HEVC vai o original limpo, com o motivo do aviso", ["decoder", "encoder", "failed", "no-webcodecs"].includes(r.motivo), String(r.motivo))
  }
}
writeFileSync(join(SAIDA, "resultados.json"), JSON.stringify(resultados, null, 2))
console.log(falhas.length ? `\n${falhas.length} FALHAS:\n${falhas.join("\n")}` : "\nTUDO OK")
process.exit(falhas.length ? 1 : 0)
