/**
 * The page side of `scripts/provar-compressao.mjs`: makes three sample files
 * in the browser (a large photo with GPS in its Exif, a high-bitrate video
 * with audio and a location box, an animated GIF with a comment), runs them
 * through `lib/compressao`, and checks what comes out. Bundled by esbuild.
 */

import { compressImage, IMAGE_BUDGETS } from "../../packages/ui/src/lib/images.js"
import { podeTranscodificar, prepararGif, prepararImagem, prepararVideo } from "../../packages/ui/src/lib/compressao/index.js"
import { readBlob } from "../../packages/ui/src/lib/compressao/bytes.js"
import { gifFrameCount } from "../../packages/ui/src/lib/compressao/metadados.js"
import { bytesSource, readMovie } from "../../packages/ui/src/lib/compressao/mp4Reader.js"
import { audioSampleEntry, avcSampleEntry, box, fullBox, muxMp4, type MuxSample, type MuxTrack } from "../../packages/ui/src/lib/compressao/mp4Writer.js"

const SECRET = "SECRET-38.7223N-9.1393W"
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0))
const criarWorker = (): Worker => new Worker("/worker.js", { type: "module" })

function contem(bytes: Uint8Array, texto: string): boolean {
  const alvo = ascii(texto)
  fora: for (let i = 0; i + alvo.length <= bytes.length; i++) {
    for (let j = 0; j < alvo.length; j++) if (bytes[i + j] !== alvo[j]) continue fora
    return true
  }
  return false
}

async function guardar(nome: string, blob: Blob): Promise<void> {
  await fetch(`/guardar/${nome}`, { method: "POST", body: blob })
}

function dataUrlParaBlob(dataUrl: string): Blob {
  const tipo = dataUrl.slice(5, dataUrl.indexOf(";"))
  const binario = atob(dataUrl.slice(dataUrl.indexOf(",") + 1))
  return new Blob([Uint8Array.from(binario, (c) => c.charCodeAt(0))], { type: tipo })
}

/** An APP1 Exif segment with a GPS IFD carrying the secret, spliced after SOI. */
function comExif(jpeg: Uint8Array): Uint8Array {
  const valor = [...ascii(SECRET), 0]
  const tiff = [
    ...ascii("MM\0*"), 0, 0, 0, 8,
    0, 1, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26,
    0, 0, 0, 0,
    0, 1, 0, 0x1b, 0, 7, 0, 0, 0, valor.length, 0, 0, 0, 44,
    0, 0, 0, 0,
    ...valor,
  ]
  const segmento = [...ascii("Exif\0\0"), ...tiff]
  const comprimento = segmento.length + 2
  const out = new Uint8Array(jpeg.length + comprimento + 2)
  out.set(jpeg.subarray(0, 2))
  out.set([0xff, 0xe1, comprimento >> 8, comprimento & 0xff, ...segmento], 2)
  out.set(jpeg.subarray(2), 2 + comprimento + 2)
  return out
}

/** A photo-like picture: gradients, shapes and sensor-like noise. */
function desenharFoto(largura: number, altura: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.width = largura
  canvas.height = altura
  const ctx = canvas.getContext("2d")!
  const g = ctx.createLinearGradient(0, 0, largura, altura)
  g.addColorStop(0, "#3a6ea5")
  g.addColorStop(0.5, "#d9a441")
  g.addColorStop(1, "#2f4f2f")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, largura, altura)
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `hsl(${(i * 47) % 360} 60% 50% / 0.6)`
    ctx.beginPath()
    ctx.arc((i * 997) % largura, (i * 613) % altura, 40 + ((i * 31) % 300), 0, Math.PI * 2)
    ctx.fill()
  }
  const imagem = ctx.getImageData(0, 0, largura, altura)
  let semente = 12345
  for (let i = 0; i < imagem.data.length; i += 4) {
    semente = (semente * 1103515245 + 12345) & 0x7fffffff
    const ruido = (semente % 33) - 16
    imagem.data[i] = imagem.data[i]! + ruido
    imagem.data[i + 1] = imagem.data[i + 1]! + ruido
    imagem.data[i + 2] = imagem.data[i + 2]! + ruido
  }
  ctx.putImageData(imagem, 0, 0)
  return canvas
}

async function jpegComGps(largura: number, altura: number, qualidade: number): Promise<File> {
  const canvas = desenharFoto(largura, altura)
  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/jpeg", qualidade))
  return new File([comExif(await readBlob(blob)) as BlobPart], "foto.jpg", { type: "image/jpeg" })
}

/** A high-bitrate 1080p60 H.264 video with a tone, written with VideoEncoder and the in-house muxer. */
async function gerarVideo(segundos: number): Promise<{ ficheiro: File; audio: string }> {
  const largura = 1920
  const altura = 1080
  const fps = 60
  let config: VideoEncoderConfig | null = null
  for (const codec of ["avc1.64002a", "avc1.4d002a", "avc1.42002a", "avc1.640028"]) {
    const candidato: VideoEncoderConfig = { codec, width: largura, height: altura, bitrate: 30_000_000, framerate: fps, avc: { format: "avc" } }
    if ((await VideoEncoder.isConfigSupported(candidato)).supported) {
      config = candidato
      break
    }
  }
  if (!config) throw new Error("no H.264 encoder to make the sample video")
  const amostras: MuxSample[] = []
  let entrada: Uint8Array | null = null
  const codificador = new VideoEncoder({
    output: (chunk, meta) => {
      const dados = new Uint8Array(chunk.byteLength)
      chunk.copyTo(dados)
      amostras.push({ data: dados, duration: 1500, keyframe: chunk.type === "key" })
      const d = meta?.decoderConfig?.description
      if (d && !entrada) entrada = avcSampleEntry(largura, altura, ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d as ArrayBuffer).slice())
    },
    error: (e) => {
      throw e
    },
  })
  codificador.configure(config)
  const canvas = new OffscreenCanvas(largura, altura)
  const ctx = canvas.getContext("2d")!
  const ruido = desenharFoto(largura, altura)
  for (let i = 0; i < segundos * fps; i++) {
    ctx.drawImage(ruido, (i * 7) % 200 - 100, 0)
    ctx.fillStyle = "#fff"
    ctx.beginPath()
    ctx.arc((i * 13) % largura, altura / 2 + Math.sin(i / 10) * 300, 120, 0, Math.PI * 2)
    ctx.fill()
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1_000_000) / fps), duration: Math.round(1_000_000 / fps) })
    codificador.encode(frame, { keyFrame: i % 120 === 0 })
    frame.close()
  }
  await codificador.flush()
  codificador.close()

  const trilhas: MuxTrack[] = [{ kind: "video", timescale: 90000, width: largura, height: altura, sampleEntry: entrada!, samples: amostras }]
  const audio = await gerarAudio(segundos)
  if (audio) trilhas.push(audio.trilha)
  const partes = muxMp4(trilhas)
  // A phone-style location box after the media, as some cameras write it.
  const local = box("udta", box("©xyz", Uint8Array.of(0, 23, 0x15, 0xc7), Uint8Array.from(ascii(SECRET))))
  const ficheiro = new File([...partes, local] as BlobPart[], "video.mp4", { type: "video/mp4" })
  return { ficheiro, audio: audio?.codec ?? "none" }
}

/** A 440 Hz tone as AAC (esds) or Opus (dOps), whichever this engine encodes. */
async function gerarAudio(segundos: number): Promise<{ trilha: MuxTrack; codec: string } | null> {
  if (typeof AudioEncoder !== "function") return null
  const taxa = 48000
  for (const codec of ["mp4a.40.2", "opus"]) {
    const config = { codec, sampleRate: taxa, numberOfChannels: 2, bitrate: 128_000 }
    let suportado = false
    try {
      suportado = (await AudioEncoder.isConfigSupported(config)).supported === true
    } catch {
      suportado = false
    }
    if (!suportado) continue
    const amostras: MuxSample[] = []
    let descricao: Uint8Array | null = null
    const codificador = new AudioEncoder({
      output: (chunk, meta) => {
        const dados = new Uint8Array(chunk.byteLength)
        chunk.copyTo(dados)
        amostras.push({ data: dados, duration: Math.round(((chunk.duration ?? 0) * taxa) / 1_000_000) || (codec === "opus" ? 960 : 1024), keyframe: true })
        const d = meta?.decoderConfig?.description
        if (d && !descricao) descricao = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d as ArrayBuffer).slice()
      },
      error: (e) => {
        throw e
      },
    })
    codificador.configure(config)
    const bloco = 1024
    for (let inicio = 0; inicio < segundos * taxa; inicio += bloco) {
      const dados = new Float32Array(bloco * 2)
      for (let i = 0; i < bloco; i++) {
        const v = 0.3 * Math.sin((2 * Math.PI * 440 * (inicio + i)) / taxa)
        dados[i] = v
        dados[bloco + i] = v
      }
      const audio = new AudioData({ format: "f32-planar", sampleRate: taxa, numberOfFrames: bloco, numberOfChannels: 2, timestamp: Math.round((inicio * 1_000_000) / taxa), data: dados })
      codificador.encode(audio)
      audio.close()
    }
    await codificador.flush()
    codificador.close()
    if (amostras.length === 0) continue
    let configuracao: Uint8Array
    if (codec === "opus") {
      configuracao = box("dOps", Uint8Array.of(0, 2, 0x01, 0x38, 0, 0, 0xbb, 0x80, 0, 0, 0))
    } else {
      const asc = descricao ?? Uint8Array.of(0x11, 0x90)
      // WebKit hands over a whole ES descriptor (the QuickTime "magic cookie"), Chromium the bare AudioSpecificConfig.
      if (asc[0] === 0x03) configuracao = fullBox("esds", 0, 0, asc)
      else {
      const dsi = [0x05, asc.length, ...asc]
      const dcd = [0x04, 13 + dsi.length, 0x40, 0x15, 0, 0, 0, 0, 1, 0xf4, 0, 0, 1, 0xf4, 0, ...dsi]
      const es = [0x03, 3 + dcd.length + 3, 0, 1, 0, ...dcd, 0x06, 1, 2]
      configuracao = fullBox("esds", 0, 0, Uint8Array.from(es))
      }
    }
    const fourcc = codec === "opus" ? "Opus" : "mp4a"
    return { trilha: { kind: "audio", timescale: taxa, sampleEntry: audioSampleEntry(fourcc, 2, taxa, configuracao), samples: amostras }, codec }
  }
  return null
}

/** An animated GIF: 3-3-2 palette, LZW with a clear code every 250 pixels so codes stay 9 bits. */
function gerarGif(largura: number, altura: number, quadros: number): File {
  const bytes: number[] = [...ascii("GIF89a"), largura & 0xff, largura >> 8, altura & 0xff, altura >> 8, 0xf7, 0, 0]
  for (let i = 0; i < 256; i++) bytes.push(((i >> 5) & 7) * 36, ((i >> 2) & 7) * 36, (i & 3) * 85)
  bytes.push(0x21, 0xff, 11, ...ascii("NETSCAPE2.0"), 3, 1, 0, 0, 0)
  bytes.push(0x21, 0xfe, SECRET.length, ...ascii(SECRET), 0)
  for (let q = 0; q < quadros; q++) {
    bytes.push(0x21, 0xf9, 4, 0, 4, 0, 0, 0)
    bytes.push(0x2c, 0, 0, 0, 0, largura & 0xff, largura >> 8, altura & 0xff, altura >> 8, 0, 8)
    const codigos: number[] = [256]
    let desdeLimpo = 0
    for (let y = 0; y < altura; y++) {
      for (let x = 0; x < largura; x++) {
        const dx = x - (largura / 2 + Math.cos(q / 3) * largura * 0.3)
        const dy = y - (altura / 2 + Math.sin(q / 3) * altura * 0.3)
        const dentro = dx * dx + dy * dy < 2500
        const r = dentro ? 7 : Math.floor((x / largura) * 7)
        const g = dentro ? 7 : Math.floor((y / altura) * 7)
        const b = (q + x + y) & 3
        codigos.push((r << 5) | (g << 2) | b)
        if (++desdeLimpo === 250) {
          codigos.push(256)
          desdeLimpo = 0
        }
      }
    }
    codigos.push(257)
    const dados: number[] = []
    let acumulador = 0
    let bits = 0
    for (const codigo of codigos) {
      acumulador |= codigo << bits
      bits += 9
      while (bits >= 8) {
        dados.push(acumulador & 0xff)
        acumulador >>= 8
        bits -= 8
      }
    }
    if (bits > 0) dados.push(acumulador & 0xff)
    for (let i = 0; i < dados.length; i += 255) {
      const pedaco = dados.slice(i, i + 255)
      bytes.push(pedaco.length, ...pedaco)
    }
    bytes.push(0)
  }
  bytes.push(0x3b)
  return new File([Uint8Array.from(bytes)], "animado.gif", { type: "image/gif" })
}

/** Load a video and play it until time moves. */
async function toca(blob: Blob): Promise<{ largura: number; altura: number; duracao: number; avancou: boolean }> {
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  const url = URL.createObjectURL(blob)
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve()
      video.onerror = () => reject(new Error(`video error ${video.error?.code}`))
      setTimeout(() => reject(new Error("loadedmetadata timeout")), 15000)
      video.src = url
    })
    await video.play()
    const inicio = performance.now()
    while (video.currentTime <= 0 && performance.now() - inicio < 5000) await new Promise((r) => setTimeout(r, 50))
    return { largura: video.videoWidth, altura: video.videoHeight, duracao: video.duration, avancou: video.currentTime > 0 }
  } finally {
    video.pause()
    URL.revokeObjectURL(url)
  }
}

async function descodifica(blob: Blob): Promise<{ largura: number; altura: number }> {
  const bitmap = await createImageBitmap(blob)
  const r = { largura: bitmap.width, altura: bitmap.height }
  bitmap.close()
  return r
}

async function correr(motor: string): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = { motor, userAgent: navigator.userAgent }
  const erro = (e: unknown): string => (e instanceof Error ? e.message : String(e))
  r["podeTranscodificar"] = await podeTranscodificar()
  r["webcodecs"] = { VideoEncoder: typeof VideoEncoder, AudioEncoder: typeof AudioEncoder, ImageDecoder: typeof (globalThis as { ImageDecoder?: unknown }).ImageDecoder, OffscreenCanvas: typeof OffscreenCanvas }
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  r["canvasEscreve"] = ["image/webp", "image/avif", "image/jpeg"].filter((t) => canvas.toDataURL(t).startsWith(`data:${t}`))

  // (a) A 12 MP photo with GPS.
  try {
    const foto = await jpegComGps(4000, 3000, 0.95)
    await guardar(`${motor}-foto-antes.jpg`, foto)
    const fotoBytes = await readBlob(foto)
    const saida = await prepararImagem(foto, IMAGE_BUDGETS.post)
    const blob = dataUrlParaBlob(saida.dataUrl)
    await guardar(`${motor}-foto-depois.${blob.type.split("/")[1]}`, blob)
    const bytes = await readBlob(blob)
    r["foto"] = {
      antes: saida.antes,
      depois: saida.depois,
      tipo: blob.type,
      gpsNaOrigem: contem(fotoBytes, SECRET),
      gpsNaSaida: contem(bytes, SECRET),
      exifNaSaida: contem(bytes, "Exif"),
      descodifica: await descodifica(blob),
    }
    await prepararImagem(foto, IMAGE_BUDGETS.post, { original: true }).then(
      () => ((r["foto"] as Record<string, unknown>)["originalRecusado"] = false),
      (e) => ((r["foto"] as Record<string, unknown>)["originalRecusado"] = erro(e)),
    )
    // The privacy bug: a small JPEG that already fits passes without re-encoding.
    const pequena = await jpegComGps(800, 600, 0.6)
    const intacta = await compressImage(pequena, IMAGE_BUDGETS.post)
    const intactaBlob = dataUrlParaBlob(intacta.dataUrl)
    r["fotoPequena"] = {
      antes: pequena.size,
      depois: intacta.bytes,
      recoded: intacta.recoded,
      gpsNaSaida: contem(await readBlob(intactaBlob), SECRET),
      descodifica: await descodifica(intactaBlob),
    }
  } catch (e) {
    r["foto"] = { erro: erro(e) }
  }

  // (b) A short high-bitrate video with audio and a location box.
  try {
    const { ficheiro, audio } = await gerarVideo(5)
    await guardar(`${motor}-video-antes.mp4`, ficheiro)
    const progresso: number[] = []
    const inicio = performance.now()
    const saida = await prepararVideo(ficheiro, { criarWorker, onProgresso: (f) => progresso.push(f) })
    const ms = Math.round(performance.now() - inicio)
    await guardar(`${motor}-video-depois.mp4`, saida.blob)
    const bytes = await readBlob(saida.blob)
    const filme = await readMovie(bytesSource(bytes))
    const v = filme.tracks.find((t) => t.kind === "video")
    const a = filme.tracks.find((t) => t.kind === "audio")
    r["video"] = {
      antes: ficheiro.size,
      depois: saida.bytes,
      audioDaOrigem: audio,
      recoded: saida.recoded,
      motivo: saida.motivo ?? null,
      ms,
      progressos: progresso.length,
      ultimoProgresso: progresso[progresso.length - 1] ?? null,
      gpsNaSaida: contem(bytes, SECRET),
      codec: v?.codec,
      tamanho: [saida.width, saida.height],
      fps: v ? Math.round(v.samples.length / v.duration) : null,
      audioNaSaida: a?.codec ?? null,
      toca: await toca(saida.blob).catch(erro),
    }
    // Cancel half way.
    const controlo = new AbortController()
    r["cancelar"] = await prepararVideo(ficheiro, {
      criarWorker,
      sinal: controlo.signal,
      onProgresso: (f) => {
        if (f > 0.2) controlo.abort()
      },
    }).then(
      (s) => `not cancelled (${s.motivo ?? "recoded"})`,
      erro,
    )
    // Send original: remuxed, location gone, never re-encoded.
    const original = await prepararVideo(ficheiro, { criarWorker, original: true })
    r["videoOriginal"] = { bytes: original.bytes, recoded: original.recoded, motivo: original.motivo, gpsNaSaida: contem(await readBlob(original.blob), SECRET), toca: await toca(original.blob).catch(erro) }
  } catch (e) {
    r["video"] = { erro: erro(e) }
  }

  // (c) An animated GIF with a comment.
  try {
    const gif = gerarGif(320, 240, 24)
    await guardar(`${motor}-gif-antes.gif`, gif)
    const comoImagem = await prepararImagem(gif, IMAGE_BUDGETS.chat)
    const imagemBytes = await readBlob(dataUrlParaBlob(comoImagem.dataUrl))
    const comoVideo = await prepararGif(gif, { criarWorker })
    if (comoVideo) await guardar(`${motor}-gif-depois.mp4`, comoVideo.blob)
    r["gif"] = {
      antes: gif.size,
      quadros: gifFrameCount(await readBlob(gif)),
      comoImagem: { bytes: comoImagem.bytes, recoded: comoImagem.recoded, quadros: gifFrameCount(imagemBytes), comentario: contem(imagemBytes, SECRET), descodifica: await descodifica(dataUrlParaBlob(comoImagem.dataUrl)) },
      comoVideo: comoVideo
        ? { bytes: comoVideo.bytes, tamanho: [comoVideo.width, comoVideo.height], duracao: comoVideo.duration, comentario: contem(await readBlob(comoVideo.blob), SECRET), toca: await toca(comoVideo.blob).catch(erro) }
        : null,
    }
  } catch (e) {
    r["gif"] = { erro: erro(e) }
  }
  return r
}

;(globalThis as unknown as { prova: unknown }).prova = { correr }
