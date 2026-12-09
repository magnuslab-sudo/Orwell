/**
 * Feed compression inside the desktop app (1.4.11): the BUILT `apps/client/out` (real main
 * process, preload and renderer, through `secretaria.mjs`), the real feed composer, the
 * real compressor and its packaged worker. Not a bench page: the person's own path.
 *
 *   npm run build && node scripts/provar-compressao-electron.mjs [pasta-de-saida]
 *
 * Needs `ffmpeg`, `ffprobe` and `exiftool` on the PATH (they make the samples and read
 * what comes out). Three samples, each carrying a location and other metadata:
 *   - a 4000 x 3000 JPEG with GPS, camera make and model in its Exif;
 *   - a 5 s 1080p60 H.264 MP4 at 30 Mbit/s with AAC, a location (the `©xyz` atom),
 *     a title and a comment;
 *   - an animated GIF with a comment.
 * Ana creates her account in the app, opens Feed, attaches the photo and the GIF (the
 * composer's draft holds exactly what will be sent), then the video, and publishes; the
 * video is read from the draft (the Blob the composer got from the compressor and sent).
 *
 * Checks: each sample had its metadata (control), and each output has no GPS, no location,
 * no comment, no camera, no title, none of the marker strings anywhere in its bytes, by
 * `exiftool` and `ffprobe` and by a byte search; the photo is smaller; the outputs decode.
 *
 * All local and disposable: `servidor-descartavel.mjs` (ports 8828 and 8829), a temporary
 * data folder for the app. No installer, no network beyond 127.0.0.1.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { criarConta, passarOFicheiroDaConta } from "./conta.mjs"
import { verificador } from "./fase7-comum.mjs"
import { abrirSecretaria } from "./secretaria.mjs"
import { RAIZ, levantarServidor } from "./servidor-descartavel.mjs"

const PORTS = { frente: Number(process.env.E2E_PORTA_DA_FRENTE ?? 8828), servidor: Number(process.env.E2E_PORTA_DO_SERVIDOR ?? 8829) }
const SAIDA = resolve(process.argv[2] ?? join(RAIZ, ".verify-data", "prova-compressao-electron"))
mkdirSync(SAIDA, { recursive: true })
const { check, resumo } = verificador()

const MARCA = "SEGREDO-38.7223N"
const corre = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
const exif = (ficheiro) => JSON.parse(corre("exiftool", ["-j", "-a", "-G1", "-ee", ficheiro]))[0]
const temChave = (dados, padrao) => Object.keys(dados).filter((k) => padrao.test(k))
const bytesTem = (ficheiro, texto) => readFileSync(ficheiro).includes(Buffer.from(texto))
const ffprobe = (ficheiro) => JSON.parse(corre("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", ficheiro]))

// ------------------------------------------------------------------ the samples
const amostras = mkdtempSync(join(tmpdir(), "orwell-compressao-electron-"))
const FOTO = join(amostras, "foto.jpg")
const VIDEO = join(amostras, "video.mp4")
const GIF = join(amostras, "anim.gif")
// Sensor-like noise, so the photo is as heavy as a camera's.
corre("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=4000x3000,noise=alls=30:allf=t", "-frames:v", "1", "-q:v", "2", FOTO])
corre("exiftool", ["-overwrite_original", "-GPSLatitude=38.7223", "-GPSLatitudeRef=N", "-GPSLongitude=9.1393", "-GPSLongitudeRef=W", "-Make=MarcaDaCamara", "-Model=ModeloDaCamara", `-ImageDescription=${MARCA}`, "-DateTimeOriginal=2026:12:08 10:00:00", FOTO])
corre("ffmpeg", [
  "-y", "-v", "error",
  "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=60",
  "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
  "-t", "5", "-c:v", "libx264", "-b:v", "30M", "-maxrate", "30M", "-bufsize", "60M", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "128k",
  "-metadata", "location=+38.7223-009.1393/", "-metadata", `title=${MARCA}`, "-metadata", `comment=${MARCA}`,
  "-movflags", "+faststart+use_metadata_tags",
  VIDEO,
])
corre("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=10", "-t", "2", "-loop", "0", GIF])
corre("exiftool", ["-overwrite_original", `-Comment=${MARCA}`, GIF])

const fotoAntes = exif(FOTO)
check("controlo: a foto tem GPS, câmara e a marca", temChave(fotoAntes, /GPS/).length > 0 && fotoAntes["IFD0:Make"] === "MarcaDaCamara" && bytesTem(FOTO, MARCA))
const videoAntes = exif(VIDEO)
check("controlo: o vídeo tem localização e a marca", temChave(videoAntes, /GPS|Location/i).length > 0 && bytesTem(VIDEO, MARCA), temChave(videoAntes, /GPS|Location/i).join(","))
check("controlo: o GIF tem o comentário", bytesTem(GIF, MARCA))

// ------------------------------------------------------------------ the app
const srv = await levantarServidor({ ...PORTS, etiqueta: "compressao-electron" })
const app = await abrirSecretaria({ rotulo: "compressao" })
try {
  const { page } = app
  await criarConta(page, { nome: "Ana", servidor: srv.NOME, canalOficial: false, ficheiro: false })
  await passarOFicheiroDaConta(page, { guardar: false })
  await page.getByRole("button", { name: "Configurações", exact: true }).first().waitFor({ timeout: 90_000 })
  console.log(`app: ${await page.evaluate(() => navigator.userAgent)}`)

  await page.getByRole("button", { name: "Feed", exact: true }).first().click()
  // The feed shows a closed composer; "Nova publicação" opens it.
  await page.getByRole("button", { name: "Nova publicação", exact: true }).first().click()
  // The post body is the rich editor (a contenteditable since the feed work), not a field with a placeholder.
  const corpo = page.locator('[contenteditable="true"]').last()
  await corpo.waitFor({ timeout: 15_000 })
  const legenda = {
    fill: async (texto) => {
      await corpo.click()
      await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A")
      await page.keyboard.type(texto)
    },
  }
  const imagens = page.locator('input[type="file"][accept="image/png,image/jpeg,image/webp,image/gif"]').first()

  /** The draft's n-th image (a data URL), saved to disk. */
  async function guardarDoRascunho(n, nome) {
    const img = page.locator(".draft-images .draft-image img").nth(n)
    await img.waitFor({ timeout: 60_000 })
    const src = (await img.getAttribute("src")) ?? ""
    const tipo = src.slice(5, src.indexOf(";"))
    const ficheiro = join(SAIDA, `${nome}.${tipo.split("/")[1] ?? "bin"}`)
    writeFileSync(ficheiro, Buffer.from(src.slice(src.indexOf(",") + 1), "base64"))
    return { ficheiro, tipo }
  }

  await imagens.setInputFiles(FOTO)
  const foto = await guardarDoRascunho(0, "foto-depois")
  await imagens.setInputFiles(GIF)
  const gif = await guardarDoRascunho(1, "gif-depois")
  await legenda.fill("Fotografia e GIF")
  await page.getByRole("button", { name: "Publicar", exact: true }).click()
  await page.locator(".card.post").first().waitFor({ timeout: 60_000 })

  // The compressor's output as the composer holds it: every video Blob the page turns into a URL
  // (the draft reads its duration and poster from it). The chosen File itself is left out.
  await page.evaluate(() => {
    const original = URL.createObjectURL.bind(URL)
    globalThis.__videosDoRascunho = []
    URL.createObjectURL = (objecto) => {
      if (objecto instanceof Blob && !(objecto instanceof File) && /^video\//.test(objecto.type)) globalThis.__videosDoRascunho.push(objecto)
      return original(objecto)
    }
  })
  await page.locator('input[type="file"][accept="video/mp4,video/webm,video/quicktime"]').first().setInputFiles(VIDEO)
  const rascunho = page.locator(".draft-video")
  await rascunho.locator("img").waitFor({ timeout: 180_000 })
  const estado = await page.locator(".composer-actions").locator("..").innerText().catch(() => "")
  await legenda.fill("Vídeo")
  await page.getByRole("button", { name: "Publicar", exact: true }).click()
  await page.locator(".card.post").first().waitFor({ timeout: 60_000 })
  await page.waitForFunction(() => !document.querySelector(".envio-do-video"), null, { timeout: 120_000 })
  const base64 = await page.evaluate(async () => {
    const blob = globalThis.__videosDoRascunho.at(-1)
    if (!blob) return ""
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let texto = ""
    for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(texto)
  })
  check("the composer produced a video (the compressor's output)", base64.length > 0)
  const video = join(SAIDA, "video-depois.mp4")
  writeFileSync(video, Buffer.from(base64, "base64"))
  const registoDaCompressao = estado.replace(/\s+/g, " ").slice(0, 300)

  // ------------------------------------------------------------------ what came out
  const fotoDepois = exif(foto.ficheiro)
  console.log(`\nfoto: ${foto.tipo} ${statSync(FOTO).size} -> ${statSync(foto.ficheiro).size} bytes`)
  check("foto: sai mais pequena", statSync(foto.ficheiro).size < statSync(FOTO).size)
  check("foto: sem GPS", temChave(fotoDepois, /GPS/).length === 0, temChave(fotoDepois, /GPS/).join(","))
  check("foto: sem Exif de câmara nem data", temChave(fotoDepois, /^(IFD0|ExifIFD|XMP|IPTC|ICC-header)/).filter((k) => !/ICC/.test(k)).length === 0, temChave(fotoDepois, /^(IFD0|ExifIFD|XMP|IPTC)/).join(","))
  check("foto: a marca não está nos bytes", !bytesTem(foto.ficheiro, MARCA) && !bytesTem(foto.ficheiro, "MarcaDaCamara"))
  check("foto: descodifica", Number(fotoDepois["File:ImageWidth"] ?? fotoDepois["RIFF:ImageWidth"] ?? fotoDepois["VP8L:ImageWidth"] ?? fotoDepois["VP8:ImageWidth"] ?? fotoDepois["Composite:ImageSize"]?.split("x")[0] ?? 0) > 0 || ffprobe(foto.ficheiro).streams.length === 1)

  const gifDepois = exif(gif.ficheiro)
  console.log(`gif: ${gif.tipo} ${statSync(GIF).size} -> ${statSync(gif.ficheiro).size} bytes`)
  check("gif: sem o comentário", !bytesTem(gif.ficheiro, MARCA) && temChave(gifDepois, /Comment/).length === 0, temChave(gifDepois, /Comment/).join(","))
  check("gif: continua animado", Number(gifDepois["GIF:FrameCount"] ?? gifDepois["Composite:FrameCount"] ?? 0) > 1 || /webp/.test(gif.tipo), JSON.stringify({ quadros: gifDepois["GIF:FrameCount"], tipo: gif.tipo }))

  const videoDepois = exif(video)
  const sonda = ffprobe(video)
  const etiquetas = { ...(sonda.format.tags ?? {}), ...Object.assign({}, ...sonda.streams.map((s) => s.tags ?? {})) }
  console.log(`vídeo: ${statSync(VIDEO).size} -> ${statSync(video).size} bytes; ${sonda.streams.map((s) => `${s.codec_type}:${s.codec_name}${s.width ? ` ${s.width}x${s.height}` : ""}`).join(", ")}; ${registoDaCompressao}`)
  check("vídeo: sem localização (exiftool)", temChave(videoDepois, /GPS|Location/i).length === 0, temChave(videoDepois, /GPS|Location/i).join(","))
  check("vídeo: sem localização, título nem comentário (ffprobe)", !Object.keys(etiquetas).some((k) => /location|xyz|title|comment/i.test(k)), JSON.stringify(etiquetas))
  check("vídeo: a marca e as coordenadas não estão nos bytes", !bytesTem(video, MARCA) && !bytesTem(video, "+38.7223"))
  check("vídeo: tem imagem e descodifica", sonda.streams.some((s) => s.codec_type === "video") && Number(sonda.format.duration) > 4)
  if (statSync(video).size < statSync(VIDEO).size) check("vídeo: recodificado e mais pequeno", true)
  else console.log("vídeo: foi o original limpo (este motor não recodificou); a localização é o que se mede")
  check("nenhum erro de página na app", !app.registo.some((l) => l.startsWith("PAGEERROR")), app.registo.filter((l) => l.startsWith("PAGEERROR")).slice(0, 3).join(" | "))
} catch (erro) {
  // What the app showed when it stopped: the first thing to look at.
  await app.page.screenshot({ path: join(SAIDA, "falha.png") }).catch(() => {})
  check("the proof reached the end", false, String(erro?.message ?? erro).split("\n")[0])
} finally {
  await app.fechar()
  await srv.fechar()
}
console.log(`\nsaídas em ${SAIDA}`)
process.exit(resumo() ? 0 : 1)
