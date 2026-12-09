/**
 * Media compression at upload: the public API.
 *
 * Everything happens on this device, before encryption, and never touches the
 * network. Every output is free of metadata (location, camera, times), even
 * when the person chooses to send the original.
 *
 *   prepararImagem(file, budget, { original? })
 *     -> CompressedImage & { antes, depois }
 *     Shrinks to the budget (`IMAGE_BUDGETS.chat`, `.post`...). With
 *     `original`, skips resizing and re-encoding but still strips metadata, and
 *     refuses ("the original image is too large to send") what does not fit.
 *
 *   prepararVideo(file, { onProgresso?, sinal?, original?, criarWorker? })
 *     -> { blob, mediaType, bytes, width, height, duration, recoded, motivo? }
 *     Transcodes to H.264 1080p30 under `VIDEO_MAX_BYTES` with WebCodecs, in a
 *     Worker. When that is not possible or not worth it, the original goes
 *     (remuxed without metadata when it is MP4 or MOV) and `motivo` says why;
 *     the UI tells the person (`EstadoDaCompressao`). Throws the stable errors
 *     "this video format is not accepted", "the video is too large", "the video
 *     is too long" and "the video compression was cancelled".
 *
 *   prepararGif(file, { onProgresso?, sinal?, criarWorker? })
 *     -> the same result as prepararVideo, or null
 *     An animated GIF above `GIF.toVideoAboveBytes` as an MP4 that loops.
 *     `null` means: treat it as an image, as before.
 *
 *   podeTranscodificar() -> Promise<boolean>
 *     Whether this device can shrink videos (WebCodecs with an H.264 encoder).
 *
 * Thresholds: `config.ts`. Decisions: `decisions.ts`.
 */

import { VIDEO_MAX_BYTES, VIDEO_MAX_SEGUNDOS, videoAceite } from "@enclave/protocol"
import { blobParaDataUrl, compressImage, dataUrlBytes, type CompressedImage, type ImageBudget } from "../images.js"
import { tipoDoVideo } from "../videos.js"
import { readBlob } from "./bytes.js"
import { VIDEO } from "./config.js"
import { shouldConvertGif } from "./decisions.js"
import { gifToVideo } from "./gif.js"
import { gifFrameCount, sniffImageType, stripMetadata } from "./metadados.js"
import { chooseEncoder, ERRO_VIDEO_SEM_SEGURANCA, hasWebCodecs, processVideo, type KeepReason, type VideoResult } from "./transcode.js"
import type { WorkerRequest, WorkerResponse } from "./worker.js"

/** Errors that end the job as they are: no second try with the original. */
const ERROS_FINAIS: ReadonlySet<string> = new Set(["the video is too long", "the video is too large", ERRO_VIDEO_SEM_SEGURANCA])

export type { KeepReason } from "./transcode.js"
export { GIF, IMAGE, VIDEO } from "./config.js"

export interface ImagemPreparada extends CompressedImage {
  /** Bytes of the file chosen. */
  antes: number
  /** Bytes that go. */
  depois: number
}

export interface VideoPreparado {
  blob: Blob
  mediaType: string
  bytes: number
  /** Display size, after rotation; 0 when the container could not be read (WebM). */
  width: number
  height: number
  /** Seconds; 0 when the container could not be read. */
  duration: number
  recoded: boolean
  motivo?: KeepReason
}

export interface OpcoesDoVideo {
  /** From 0 to 1. */
  onProgresso?: (fracao: number) => void
  sinal?: AbortSignal
  /** Send the original (still without metadata). */
  original?: boolean
  /** How to start the worker. The default works in hosts bundled by Vite; tests pass their own. */
  criarWorker?: () => Worker
}

let podeCache: Promise<boolean> | null = null

/** Whether this device can shrink videos: WebCodecs, a canvas off screen, and an H.264 encoder. Asked once. */
export function podeTranscodificar(): Promise<boolean> {
  podeCache ??= hasWebCodecs()
    ? chooseEncoder(1280, 720, 30, 2_000_000, false).then((config) => config !== null, () => false)
    : Promise.resolve(false)
  return podeCache
}

function cancelado(): Error {
  return new Error("the video compression was cancelled")
}

/**
 * Prepare an image. Without `original`, `compressImage` with the budget.
 * With it, the same bytes minus their metadata, or a refusal when they do
 * not fit; an image type that cannot be stripped losslessly (HEIC, BMP) is
 * compressed instead, since that is the only way to send it clean.
 */
export async function prepararImagem(file: Blob, budget: ImageBudget, opcoes: { original?: boolean } = {}): Promise<ImagemPreparada> {
  const comprimida = async (): Promise<ImagemPreparada> => {
    const imagem = await compressImage(file, budget)
    return { ...imagem, antes: file.size, depois: imagem.bytes }
  }
  if (!opcoes.original) return comprimida()

  let bytes: Uint8Array
  try {
    bytes = await readBlob(file)
  } catch {
    throw new Error("unreadable image")
  }
  const tipo = sniffImageType(bytes)
  const limpos = tipo ? stripMetadata(bytes, tipo) : null
  if (!limpos) return comprimida()
  const tecto = tipo === "image/gif" ? (budget.maxBytesAnimado ?? budget.maxBytes) : budget.maxBytes
  if (limpos.length > tecto) throw new Error("the original image is too large to send", { cause: { max: tecto } })

  const blob = new Blob([limpos as BlobPart], { type: tipo })
  let width = 0
  let height = 0
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob)
      width = bitmap.width
      height = bitmap.height
      bitmap.close()
    } catch {
      // The size is for layout only; an image the engine cannot decode still goes as chosen.
    }
  }
  const dataUrl = await blobParaDataUrl(blob)
  const depois = dataUrlBytes(dataUrl)
  return { dataUrl, bytes: depois, width, height, recoded: false, antes: file.size, depois }
}

/** The default worker. Written literally so Vite bundles `worker.ts` as a worker of the host app. */
function workerPorOmissao(): Worker {
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
}

/**
 * Run one job in a worker. Resolves with its result, rejects with the stable
 * error it threw; `null` when the worker itself could not start, so the
 * caller runs the job on this thread.
 */
function noWorker(
  pedido: Exclude<WorkerRequest, { type: "cancel" }>,
  opcoes: OpcoesDoVideo,
): Promise<VideoResult | null | "sem-worker"> {
  let worker: Worker
  try {
    worker = (opcoes.criarWorker ?? workerPorOmissao)()
  } catch {
    return Promise.resolve("sem-worker")
  }
  return new Promise((resolver, rejeitar) => {
    const acabar = (): void => {
      opcoes.sinal?.removeEventListener("abort", cancelar)
      worker.terminate()
    }
    const cancelar = (): void => {
      worker.postMessage({ type: "cancel" } satisfies WorkerRequest)
      acabar()
      rejeitar(cancelado())
    }
    opcoes.sinal?.addEventListener("abort", cancelar)
    let comecou = false
    worker.onerror = () => {
      acabar()
      // A worker that failed to load never sent anything: run here instead.
      resolver(comecou ? null : "sem-worker")
    }
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      comecou = true
      const resposta = event.data
      if (resposta.type === "progress") {
        opcoes.onProgresso?.(resposta.fraction)
        return
      }
      acabar()
      if (resposta.type === "done") {
        resolver(resposta.result)
        return
      }
      // Only the two stable errors cross over; anything else is a bug, and the original goes.
      if (resposta.message === "the video compression was cancelled") rejeitar(cancelado())
      else if (resposta.message === "the video is too long") rejeitar(new Error("the video is too long", { cause: { max: resposta.max ?? VIDEO_MAX_SEGUNDOS } }))
      else if (resposta.message === ERRO_VIDEO_SEM_SEGURANCA) rejeitar(new Error("this video cannot be sent safely"))
      else if (resposta.message === "the video is too large") rejeitar(new Error("the video is too large", { cause: { max: VIDEO_MAX_BYTES } }))
      else resolver(null)
    }
    worker.postMessage(pedido)
  })
}

/** Whether a worker can be started here at all. */
const temWorkers = (): boolean => typeof Worker === "function"

/**
 * Prepare a video for sending. See the top of this file.
 */
export async function prepararVideo(file: Blob & { name?: string }, opcoes: OpcoesDoVideo = {}): Promise<VideoPreparado> {
  if (opcoes.sinal?.aborted) throw cancelado()
  const tipo = tipoDoVideo({ type: file.type, name: file.name ?? "" })
  if (!videoAceite(tipo)) throw new Error("this video format is not accepted", { cause: { tipo } })

  const pode = await podeTranscodificar()
  const original = opcoes.original === true
  const tectoDeEntrada = pode && !original ? VIDEO.maxInputBytes : VIDEO_MAX_BYTES
  if (file.size > tectoDeEntrada) throw new Error("the video is too large", { cause: { max: tectoDeEntrada } })

  let resultado: VideoResult | null | "sem-worker" = "sem-worker"
  if (pode && !original && temWorkers()) {
    resultado = await noWorker({ type: "video", file, original, canTranscode: pode, maxSeconds: VIDEO_MAX_SEGUNDOS }, opcoes)
  }
  if (resultado === "sem-worker") {
    try {
      resultado = await processVideo(file, {
        original,
        canTranscode: pode,
        maxSeconds: VIDEO_MAX_SEGUNDOS,
        ...(opcoes.sinal ? { signal: opcoes.sinal } : {}),
        ...(opcoes.onProgresso ? { onProgress: opcoes.onProgresso } : {}),
      })
    } catch (erro) {
      if (opcoes.sinal?.aborted) throw cancelado()
      if (erro instanceof Error && ERROS_FINAIS.has(erro.message)) throw erro
      resultado = null
    }
  }
  if (resultado === null) {
    // Something failed half way: the source goes cleaned of its metadata, or not at all
    // (rule of 08/12/2026: never the original with its metadata).
    try {
      const limpo = await processVideo(file, { original: true, canTranscode: pode, maxSeconds: VIDEO_MAX_SEGUNDOS })
      resultado = { ...limpo, motivo: "failed" }
    } catch (erro) {
      if (erro instanceof Error && ERROS_FINAIS.has(erro.message)) throw erro
      throw new Error("this video cannot be sent safely")
    }
  }
  const final = resultado
  if (final.blob.size > VIDEO_MAX_BYTES) throw new Error("the video is too large", { cause: { max: VIDEO_MAX_BYTES } })
  return {
    blob: final.blob,
    mediaType: final.blob.type || tipo,
    bytes: final.blob.size,
    width: final.width,
    height: final.height,
    duration: final.duration,
    recoded: final.recoded,
    ...(final.motivo ? { motivo: final.motivo } : {}),
  }
}

/**
 * An animated GIF above the threshold, as a looping MP4; `null` to keep it an
 * image (small, still, or this device cannot encode video).
 */
export async function prepararGif(file: Blob, opcoes: Omit<OpcoesDoVideo, "original"> = {}): Promise<VideoPreparado | null> {
  if (opcoes.sinal?.aborted) throw cancelado()
  const bytes = await readBlob(file)
  if (!shouldConvertGif(bytes.length, gifFrameCount(bytes))) return null
  if (!(await podeTranscodificar())) return null
  let resultado: VideoResult | null | "sem-worker" = "sem-worker"
  if (temWorkers()) resultado = await noWorker({ type: "gif", bytes }, opcoes)
  if (resultado === "sem-worker") {
    resultado = await gifToVideo(bytes, {
      ...(opcoes.sinal ? { signal: opcoes.sinal } : {}),
      ...(opcoes.onProgresso ? { onProgress: opcoes.onProgresso } : {}),
    })
  }
  if (!resultado || resultado.blob.size > VIDEO_MAX_BYTES) return null
  return {
    blob: resultado.blob,
    mediaType: "video/mp4",
    bytes: resultado.blob.size,
    width: resultado.width,
    height: resultado.height,
    duration: resultado.duration,
    recoded: true,
  }
}
