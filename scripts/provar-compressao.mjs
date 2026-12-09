/**
 * Proof of media compression at upload (`packages/ui/src/lib/compressao/`),
 * in real engines: Chromium (Google Chrome when installed, for H.264
 * playback) and WebKit.
 *
 * It bundles the module and a test page with esbuild, serves them on a local
 * port, and in each engine makes three samples (a 12 MP photo with GPS in its
 * Exif, a 5 s 1080p60 H.264 video at 30 Mbit/s with a tone and a location box,
 * an animated GIF with a comment), runs them through the public API and
 * checks: smaller, metadata gone, and the output still decodes or plays. In
 * an engine that cannot transcode, it checks the fallback instead (the
 * original goes, cleaned, with the reason the notice explains).
 *
 * Local only. No server of the app, no network beyond 127.0.0.1.
 *
 *   node scripts/provar-compressao.mjs [pasta-das-amostras]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join, resolve } from "node:path"
import { build } from "esbuild"
import { chromium, webkit } from "playwright"
import { comLingua } from "./ambiente.mjs"

const RAIZ = resolve(import.meta.dirname, "..")
const SAIDA = join(RAIZ, ".verify-data", "prova-compressao")
const AMOSTRAS = resolve(process.argv[2] ?? join(SAIDA, "amostras"))
mkdirSync(SAIDA, { recursive: true })
mkdirSync(AMOSTRAS, { recursive: true })

await build({
  entryPoints: {
    pagina: join(RAIZ, "scripts/provar-compressao/pagina.ts"),
    worker: join(RAIZ, "packages/ui/src/lib/compressao/worker.ts"),
  },
  outdir: SAIDA,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  logLevel: "warning",
  // Vite-only imports (`?url`, `?worker`) from the audio chain the core bundles: not used here.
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
writeFileSync(join(SAIDA, "index.html"), '<!doctype html><meta charset="utf-8"><title>compressao</title><script type="module" src="/pagina.js"></script>')

const servidor = createServer((pedido, resposta) => {
  if (pedido.method === "POST" && pedido.url?.startsWith("/guardar/")) {
    const nome = decodeURIComponent(pedido.url.slice("/guardar/".length)).replace(/[^\w.-]/g, "_")
    const partes = []
    pedido.on("data", (parte) => partes.push(parte))
    pedido.on("end", () => {
      writeFileSync(join(AMOSTRAS, nome), Buffer.concat(partes))
      resposta.end("ok")
    })
    return
  }
  const semPergunta = (pedido.url ?? "/").split("?")[0]
  const caminho = semPergunta === "/" ? "/index.html" : semPergunta
  const ficheiro = join(SAIDA, caminho.replace(/\.\./g, ""))
  try {
    const tipo = ficheiro.endsWith(".js") ? "text/javascript" : "text/html"
    const corpo = readFileSync(ficheiro)
    resposta.writeHead(200, { "content-type": tipo })
    resposta.end(corpo)
  } catch {
    resposta.writeHead(404)
    resposta.end()
  }
})
await new Promise((r) => servidor.listen(0, "127.0.0.1", r))
const ENDERECO = comLingua(`http://127.0.0.1:${servidor.address().port}/`)

const falhas = []
function verificar(motor, descricao, condicao, extra = "") {
  console.log(`  ${condicao ? "ok  " : "FALHA"}  [${motor}] ${descricao}${extra ? `  ${extra}` : ""}`)
  if (!condicao) falhas.push(`${motor}: ${descricao}`)
}

async function correrEm(nome, tipo, opcoes) {
  let browser
  try {
    browser = await tipo.launch({ headless: true, ...opcoes })
  } catch (erro) {
    console.log(`  (${nome} indisponível: ${String(erro.message).split("\n")[0]})`)
    return null
  }
  try {
    const page = await browser.newPage()
    const erros = []
    page.on("pageerror", (e) => erros.push(e.message))
    page.on("console", (m) => m.type() === "error" && erros.push(m.text()))
    await page.goto(ENDERECO)
    await page.waitForFunction(() => "prova" in globalThis)
    const r = await page.evaluate((motor) => globalThis.prova.correr(motor), nome)
    r.errosDaPagina = erros
    return r
  } finally {
    await browser.close()
  }
}

const resultados = []
const chrome = await correrEm("chromium", chromium, { channel: "chrome" })
resultados.push(chrome ?? (await correrEm("chromium", chromium, {})))
resultados.push(await correrEm("webkit", webkit, {}))
servidor.close()

for (const r of resultados.filter(Boolean)) {
  const m = r.motor
  console.log(`\n${m}: ${r.userAgent}`)
  console.log(JSON.stringify(r, null, 2))
  const { foto, fotoPequena, video, videoOriginal, gif } = r
  verificar(m, "foto: a origem tem GPS", foto.gpsNaOrigem === true)
  verificar(m, "foto: sai mais pequena e dentro do tecto", foto.depois < foto.antes && foto.depois <= 400 * 1024, `${foto.antes} -> ${foto.depois}`)
  verificar(m, "foto: sem GPS nem Exif", foto.gpsNaSaida === false && foto.exifNaSaida === false)
  verificar(m, "foto: descodifica, lado maior até 2048", Math.max(foto.descodifica?.largura ?? 0, foto.descodifica?.altura ?? 0) > 0 && Math.max(foto.descodifica.largura, foto.descodifica.altura) <= 2048)
  verificar(m, "foto: o original grande é recusado com a frase estável", foto.originalRecusado === "the original image is too large to send")
  verificar(m, "foto pequena: passa sem recodificar e sem GPS", fotoPequena.recoded === false && fotoPequena.gpsNaSaida === false && fotoPequena.descodifica.largura === 800)
  if (video.erro) {
    verificar(m, `vídeo: ${video.erro}`, false)
  } else if (r.podeTranscodificar) {
    verificar(m, "vídeo: recodificado e mais pequeno", video.recoded === true && video.depois < video.antes, `${video.antes} -> ${video.depois}`)
    verificar(m, "vídeo: H.264 até 1920 e 30 fps", String(video.codec).startsWith("avc1") && Math.max(...video.tamanho) <= 1920 && video.fps <= 31, `${video.codec} ${video.tamanho} ${video.fps} fps`)
    verificar(m, "vídeo: o áudio passa", video.audioDaOrigem === "none" || video.audioNaSaida !== null, `${video.audioDaOrigem} -> ${video.audioNaSaida}`)
    verificar(m, "vídeo: progresso até 1", video.progressos > 3 && video.ultimoProgresso === 1)
    verificar(m, "vídeo: cancelar pára com a frase estável", r.cancelar === "the video compression was cancelled", r.cancelar)
  } else {
    verificar(m, "vídeo: sem WebCodecs vai o original, com o motivo do aviso", video.recoded === false && ["no-webcodecs", "encoder"].includes(video.motivo), video.motivo)
  }
  if (!video.erro) {
    verificar(m, "vídeo: sem a localização", video.gpsNaSaida === false)
    verificar(m, "vídeo: toca", typeof video.toca === "object" && video.toca.avancou === true, JSON.stringify(video.toca))
    verificar(m, "vídeo original: sem recodificar, sem localização, toca", videoOriginal.recoded === false && videoOriginal.motivo === "requested" && videoOriginal.gpsNaSaida === false && videoOriginal.toca?.avancou === true, JSON.stringify(videoOriginal))
  }
  verificar(m, "gif como imagem: animado, sem comentário, descodifica", gif.comoImagem?.quadros === gif.quadros && gif.comoImagem?.comentario === false && gif.comoImagem?.descodifica?.largura === 320)
  if (gif.comoVideo) {
    verificar(m, "gif como vídeo: mais pequeno, sem comentário, toca", gif.comoVideo.bytes < gif.antes && gif.comoVideo.comentario === false && gif.comoVideo.toca?.avancou === true, `${gif.antes} -> ${gif.comoVideo.bytes}`)
  } else {
    verificar(m, "gif: sem codificador de vídeo fica imagem", !r.podeTranscodificar || r.webcodecs.ImageDecoder !== "function")
  }
}
writeFileSync(join(SAIDA, "resultados.json"), JSON.stringify(resultados, null, 2))
console.log(falhas.length ? `\n${falhas.length} FALHAS:\n${falhas.join("\n")}` : "\nTudo verde.")
process.exit(falhas.length ? 1 : 0)
