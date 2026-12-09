/**
 * A real phone video through the upload compressor (open item of the feed
 * plan): a MOV as the camera wrote it (HEVC 10-bit `hvc1`, HLG, AAC, a
 * metadata track), fetched from the local test server. See
 * `scripts/provar-compressao-iphone.mjs`.
 */
import { podeTranscodificar, prepararVideo } from "../../packages/ui/src/lib/compressao/index.js"
import { bytesSource, readMovie } from "../../packages/ui/src/lib/compressao/mp4Reader.js"

const criarWorker = (): Worker => new Worker("/worker.js", { type: "module" })

async function toca(blob: Blob): Promise<{ largura: number; altura: number; duracao: number; avancou: boolean } | string> {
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
  } catch (erro) {
    return erro instanceof Error ? erro.message : String(erro)
  } finally {
    video.pause()
    URL.revokeObjectURL(url)
  }
}

/** A QuickTime location: the `\u00a9xyz` box or Apple's ISO 6709 key. */
function temLocalizacao(bytes: Uint8Array): boolean {
  const procurar = (agulha: number[]): boolean => {
    for (let i = 0; i + agulha.length <= bytes.length; i++) {
      let igual = true
      for (let j = 0; j < agulha.length && igual; j++) igual = bytes[i + j] === agulha[j]
      if (igual) return true
    }
    return false
  }
  return procurar([0xa9, 0x78, 0x79, 0x7a]) || procurar([..."location.ISO6709"].map((c) => c.charCodeAt(0)))
}

async function correr(motor: string, caminho: string): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = { motor, userAgent: navigator.userAgent, podeTranscodificar: await podeTranscodificar() }
  const resposta = await fetch(caminho)
  const ficheiro = new File([await resposta.blob()], "IMG_0001.MOV", { type: "video/quicktime" })
  r["antes"] = ficheiro.size
  r["localizacaoNaOrigem"] = temLocalizacao(new Uint8Array(await ficheiro.arrayBuffer()))
  r["origemToca"] = await toca(ficheiro)
  const progressos: number[] = []
  const t0 = performance.now()
  try {
    const saida = await prepararVideo(ficheiro, { criarWorker, onProgresso: (f) => progressos.push(f) })
    r["segundos"] = Math.round((performance.now() - t0) / 100) / 10
    r["depois"] = saida.bytes
    r["recoded"] = saida.recoded
    r["motivo"] = saida.motivo ?? null
    r["mediaType"] = saida.mediaType
    r["tamanho"] = [saida.width, saida.height]
    r["duracao"] = saida.duration
    r["ultimoProgresso"] = progressos.at(-1) ?? null
    try {
      const filme = await readMovie(bytesSource(new Uint8Array(await saida.blob.arrayBuffer())))
      r["pistas"] = filme.tracks.map((p) => ({ tipo: p.kind, codec: p.codec, largura: p.width, altura: p.height }))
    } catch (erro) {
      r["pistas"] = erro instanceof Error ? erro.message : String(erro)
    }
    r["toca"] = await toca(saida.blob)
    r["localizacaoNaSaida"] = temLocalizacao(new Uint8Array(await saida.blob.arrayBuffer()))
  } catch (erro) {
    r["erro"] = erro instanceof Error ? erro.message : String(erro)
  }
  return r
}

;(globalThis as unknown as { prova: unknown }).prova = { correr }
