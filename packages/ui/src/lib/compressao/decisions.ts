/**
 * The decisions of media compression, as pure functions.
 *
 * No canvas, no codec, no file here: numbers in, numbers out. Everything
 * that touches the platform (`index.ts`, `transcode.ts`, `lib/images.ts`)
 * asks these functions what to do, so the policy can be read and tested in
 * one place. The thresholds come from `config.ts`.
 */

import { GIF, IMAGE, VIDEO } from "./config.js"

export type ImageFormat = "image/webp" | "image/avif" | "image/jpeg" | "image/png"

/**
 * The output size for a long edge cap. Never upscales, keeps the aspect.
 * `even` rounds both sides down to even numbers, which H.264 and AV1 need for
 * 4:2:0 chroma; the result is never larger than the source.
 */
export function targetDimensions(width: number, height: number, maxLongEdge: number, even = false): { width: number; height: number } {
  const scale = Math.min(1, maxLongEdge / Math.max(1, width, height))
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  if (!even) return { width: Math.max(1, w), height: Math.max(1, h) }
  return { width: Math.max(2, w - (w % 2)), height: Math.max(2, h - (h % 2)) }
}

/**
 * The format to re-encode an image in, given what this engine's canvas can write.
 *
 * WebP first: transparency kept, about 30 % smaller than JPEG at the same look.
 * AVIF only when the config allows it (see `IMAGE.avifAllowed`). Without WebP,
 * a small image with transparency stays PNG, since JPEG has no alpha; anything
 * else goes JPEG, the one format every engine writes.
 */
export function chooseImageFormat(o: { webp: boolean; avif: boolean; hasAlpha: boolean; bytes: number }): ImageFormat {
  if (o.avif && IMAGE.avifAllowed) return "image/avif"
  if (o.webp) return "image/webp"
  if (o.hasAlpha && o.bytes <= IMAGE.pngWithAlphaMaxBytes) return "image/png"
  return "image/jpeg"
}

/**
 * The order in which sizes and qualities are tried: the whole quality ladder
 * at the size that fits the long edge, then the ladder again at half that
 * size, up to `IMAGE.maxHalvings` times. The first step that fits the byte
 * cap wins.
 */
export function qualityPlan(longEdge: number, maxLongEdge: number): { scale: number; quality: number }[] {
  const first = Math.min(1, maxLongEdge / Math.max(1, longEdge))
  const plan: { scale: number; quality: number }[] = []
  for (let halving = 0; halving <= IMAGE.maxHalvings; halving++) {
    for (const quality of IMAGE.qualities) plan.push({ scale: first / 2 ** halving, quality })
  }
  return plan
}

export interface VideoSource {
  /** Coded size of the frames, before any rotation. */
  width: number
  height: number
  /** Average frames per second; 0 when unknown. */
  fps: number
  /** Seconds. */
  duration: number
  /** Size of the file, in bytes. */
  bytes: number
  /** The sample entry type: "avc1", "hvc1", "vp09"... */
  videoCodec: string
  hasAudio: boolean
  /** The size to aim at, in bytes. `VIDEO.targetBytes` when absent. */
  budgetBytes?: number
}

export type VideoPlan =
  | { action: "remux" }
  | { action: "transcode"; width: number; height: number; fps: number; bitrate: number }

/** H.264 is the one video codec every receiver plays: only it may pass without re-encoding. */
const PASS_THROUGH_CODECS = new Set(["avc1", "avc3"])

/**
 * What to do with a video: copy its samples into a clean file (`remux`), or
 * re-encode it (`transcode`) at a size, frame rate and bitrate.
 *
 * The bitrate is the lower of two: what the size needs to look good
 * (`VIDEO.bitsPerPixel`), and what the byte budget can pay over the duration,
 * audio included. When the budget cannot pay even the floor of a size
 * (`VIDEO.minBitsPerPixel`), the next smaller long edge is tried: a sharp
 * 720p looks better than a 1080p made of blocks.
 */
export function planVideo(source: VideoSource): VideoPlan {
  const budget = source.budgetBytes ?? VIDEO.targetBytes
  const fps = source.fps > 0 ? Math.min(source.fps, VIDEO.maxFps) : VIDEO.maxFps
  const audio = source.hasAudio ? VIDEO.audioBitrate : 0
  const duration = Math.max(0.1, source.duration)
  const sizeBitrate = Math.floor((budget * 8) / duration) - audio
  const longEdge = Math.max(source.width, source.height)

  const qualityBitrate = (w: number, h: number): number => Math.min(VIDEO.maxBitrate, Math.round(w * h * fps * VIDEO.bitsPerPixel))

  const sourceBitrate = (source.bytes * 8) / duration - audio
  const full = targetDimensions(source.width, source.height, VIDEO.maxLongEdge, true)
  if (
    PASS_THROUGH_CODECS.has(source.videoCodec) &&
    longEdge <= VIDEO.maxLongEdge &&
    source.fps <= VIDEO.maxFps + 0.5 &&
    source.bytes <= budget &&
    sourceBitrate <= qualityBitrate(full.width, full.height) * VIDEO.passThroughBitrateFactor
  ) {
    return { action: "remux" }
  }

  const steps = [...new Set(VIDEO.longEdgeSteps.map((step) => Math.min(step, longEdge)))]
  for (const [index, step] of steps.entries()) {
    const size = targetDimensions(source.width, source.height, step, true)
    const floor = size.width * size.height * fps * VIDEO.minBitsPerPixel
    const last = index === steps.length - 1
    if (sizeBitrate < floor && !last) continue
    const wanted = Math.max(VIDEO.minBitrate, qualityBitrate(size.width, size.height))
    // The budget wins over the floor: a video over the cap does not go at all.
    const bitrate = Math.max(100_000, Math.min(wanted, sizeBitrate))
    return { action: "transcode", width: size.width, height: size.height, fps, bitrate }
  }
  // Unreachable: the last step always returns.
  return { action: "transcode", ...full, fps, bitrate: VIDEO.minBitrate }
}

/** An animated GIF heavier than the threshold becomes a video. A still GIF is an image like any other. */
export function shouldConvertGif(bytes: number, frames: number): boolean {
  return frames > 1 && bytes > GIF.toVideoAboveBytes
}

/** The bitrate for a GIF turned into video, in bit/s. */
export function gifBitrate(width: number, height: number, fps: number): number {
  return Math.max(200_000, Math.min(VIDEO.maxBitrate, Math.round(width * height * Math.min(fps, VIDEO.maxFps) * GIF.bitsPerPixel)))
}
