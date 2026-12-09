/**
 * Video transcoding on the device, with WebCodecs and nothing else.
 *
 * The chain: the in-house demuxer (`mp4Reader.ts`) reads samples from the
 * file, `VideoDecoder` turns them into frames, frames above 30 fps are
 * dropped, an `OffscreenCanvas` scales the rest, `VideoEncoder` writes H.264,
 * and the in-house muxer (`mp4Writer.ts`) writes a clean MP4. Audio is copied
 * sample for sample (AAC or Opus): re-encoding it would cost quality and buy
 * almost nothing, since audio is a small share of a video's bytes.
 *
 * This module runs the same in a Worker (`worker.ts`, the normal path) and on
 * the main thread (tests, and hosts without workers). It never touches the
 * network and never shows text: it returns what it did and why, and
 * `index.ts` turns that into what the person sees.
 */

import { VIDEO_MAX_BYTES } from "@enclave/protocol"
import { readBlob } from "./bytes.js"
import { VIDEO } from "./config.js"
import { planVideo, type VideoPlan } from "./decisions.js"
import { blobSource, MediaFormatError, readMovie, type ByteSource, type Movie, type Track } from "./mp4Reader.js"
import { audioSampleEntry, av1SampleEntry, avcSampleEntry, muxMp4, visualSampleEntry, type MuxSample, type MuxTrack } from "./mp4Writer.js"

/**
 * The stable error when a video cannot go without its metadata (rule of
 * 08/12/2026: the app never sends an original file with its metadata). See
 * `codigosDeErro.ts`.
 */
export const ERRO_VIDEO_SEM_SEGURANCA = "this video cannot be sent safely"

const semSeguranca = (): Error => new Error(ERRO_VIDEO_SEM_SEGURANCA)

/** The EBML magic: a WebM (or Matroska) file. */
function eWebm(cabeca: Uint8Array): boolean {
  return cabeca[0] === 0x1a && cabeca[1] === 0x45 && cabeca[2] === 0xdf && cabeca[3] === 0xa3
}

/**
 * Whether a WebM may carry metadata about the person: a `Tags` (0x1254C367) or
 * `Attachments` (0x1941A469) element anywhere in the file. A byte scan, not a
 * parse: a false match inside a frame only refuses the file, never lets
 * metadata through. WebM keeps location only in tags; there is no Exif.
 */
async function webmComMetadados(file: Blob): Promise<boolean> {
  const IDS = [Uint8Array.of(0x12, 0x54, 0xc3, 0x67), Uint8Array.of(0x19, 0x41, 0xa4, 0x69)]
  const JANELA = 4 * 1024 * 1024
  for (let inicio = 0; inicio < file.size; inicio += JANELA) {
    // 3 bytes of overlap, so an ID across two windows is still seen.
    const pedaco = await readBlob(file.slice(Math.max(0, inicio - 3), Math.min(file.size, inicio + JANELA)))
    for (let i = 0; i + 4 <= pedaco.length; i++) {
      for (const id of IDS) if (pedaco[i] === id[0] && pedaco[i + 1] === id[1] && pedaco[i + 2] === id[2] && pedaco[i + 3] === id[3]) return true
    }
  }
  return false
}

/**
 * Why the original (cleaned of metadata when possible) goes instead of a smaller copy.
 *
 * - `requested`: the person asked for the original.
 * - `no-webcodecs`: this engine cannot decode or encode video.
 * - `container`: not an MP4 or MOV this module reads (WebM, fragmented MP4).
 * - `audio-codec`: audio other than AAC or Opus, which cannot be copied into MP4 as is.
 * - `decoder`: this engine cannot decode this video's codec (HEVC on some systems).
 * - `encoder`: no H.264 encoder here, and the original fits anyway.
 * - `already-small`: the source is already H.264 at a sane size; recoding would only lose quality.
 * - `failed`: the codecs failed half way.
 */
export type KeepReason = "requested" | "no-webcodecs" | "container" | "audio-codec" | "decoder" | "encoder" | "already-small" | "failed"

export interface VideoResult {
  blob: Blob
  /** Display size, after rotation. 0 when the container could not be read. */
  width: number
  height: number
  /** Seconds. 0 when the container could not be read. */
  duration: number
  recoded: boolean
  motivo?: KeepReason
}

export interface ProcessOptions {
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  /** Send the original: remux it without metadata, never re-encode. */
  original?: boolean
  /** Whether this engine has WebCodecs. Asked by the caller, which caches it. */
  canTranscode: boolean
  /** The duration cap, in seconds: longer videos are refused before any work. */
  maxSeconds: number
}

function checkSignal(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error("the video compression was cancelled")
}

function displaySize(track: Track, width: number, height: number): { width: number; height: number } {
  return track.rotation === 90 || track.rotation === 270 ? { width: height, height: width } : { width, height }
}

/** The audio track can be copied into an MP4 as is: AAC or Opus, with its configuration box. */
function copyableAudio(track: Track): boolean {
  const config = track.entryChildren[0]
  if (!config) return false
  return (track.fourcc === "mp4a" && track.codec?.startsWith("mp4a.40.") === true) || track.fourcc === "Opus"
}

function audioMuxTrack(track: Track, samples: MuxSample[]): MuxTrack {
  return {
    kind: "audio",
    timescale: track.timescale,
    sampleEntry: audioSampleEntry(track.fourcc, track.channels, track.sampleRate, track.entryChildren[0]!),
    editMediaTime: track.editMediaTime,
    samples,
  }
}

async function readSamples(source: ByteSource, track: Track, signal?: AbortSignal): Promise<MuxSample[]> {
  const samples: MuxSample[] = []
  for (const sample of track.samples) {
    checkSignal(signal)
    samples.push({
      data: (await source.read(sample.offset, sample.size)).slice(),
      duration: sample.duration,
      ctsOffset: sample.cts - sample.dts,
      keyframe: sample.keyframe,
    })
  }
  return samples
}

/**
 * The same video and audio samples in a fresh file: no `udta`, no `meta`, no
 * timecode or location tracks, no creation times, no encoder name. Lossless.
 * Throws `MediaFormatError` when the audio cannot be copied as is.
 */
export async function remux(movie: Movie, source: ByteSource, signal?: AbortSignal): Promise<Uint8Array[]> {
  const video = movie.tracks.find((track) => track.kind === "video")
  const audio = movie.tracks.find((track) => track.kind === "audio")
  if (!video) throw new MediaFormatError("mp4 without a video track")
  if (audio && !copyableAudio(audio)) throw new MediaFormatError("audio codec cannot be copied")
  const tracks: MuxTrack[] = [
    {
      kind: "video",
      timescale: video.timescale,
      width: video.width,
      height: video.height,
      rotation: video.rotation,
      editMediaTime: video.editMediaTime,
      sampleEntry: visualSampleEntry(video.fourcc, video.width, video.height, ...video.entryChildren),
      samples: await readSamples(source, video, signal),
    },
  ]
  if (audio) tracks.push(audioMuxTrack(audio, await readSamples(source, audio, signal)))
  return muxMp4(tracks)
}

/** Whether this engine has the WebCodecs video classes and a canvas to scale on. */
export function hasWebCodecs(): boolean {
  return (
    typeof VideoDecoder === "function" &&
    typeof VideoEncoder === "function" &&
    typeof VideoFrame === "function" &&
    typeof EncodedVideoChunk === "function" &&
    typeof OffscreenCanvas === "function"
  )
}

/**
 * The first encoder configuration this engine supports, H.264 profiles first.
 * AV1 only when `allowAv1`: see `VIDEO.av1Codec`.
 */
export async function chooseEncoder(width: number, height: number, fps: number, bitrate: number, allowAv1: boolean): Promise<VideoEncoderConfig | null> {
  const base = { width, height, bitrate, framerate: fps, bitrateMode: "variable" as const, latencyMode: "quality" as const }
  const candidates: VideoEncoderConfig[] = VIDEO.encoderCodecs.map((codec) => ({ ...base, codec, avc: { format: "avc" as const } }))
  if (allowAv1) candidates.push({ ...base, codec: VIDEO.av1Codec })
  for (const config of candidates) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config)
      if (supported) return config
    } catch {
      // A config the engine refuses to even evaluate is a config it does not support.
    }
  }
  return null
}

/** The bytes of a codec description, whatever buffer type the engine handed over. */
export function descriptionBytes(description: AllowSharedBufferSource): Uint8Array {
  return ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description)
}

/** Wait until a codec's queue drains below `max`, by its `dequeue` event where it has one. */
function drain(codec: VideoDecoder | VideoEncoder, max: number): Promise<void> {
  const size = (): number => (codec instanceof VideoDecoder ? codec.decodeQueueSize : codec.encodeQueueSize)
  if (size() <= max) return Promise.resolve()
  return new Promise((resolve) => {
    const check = (): void => {
      if (size() > max) return
      codec.removeEventListener("dequeue", check)
      clearInterval(timer)
      resolve()
    }
    codec.addEventListener("dequeue", check)
    // Engines without the event: poll.
    const timer = setInterval(check, 5)
  })
}

/** The av1C payload: the fields of the codec string, then the sequence header OBU from the first keyframe. */
function av1Config(firstKeyframe: Uint8Array): Uint8Array {
  let at = 0
  while (at < firstKeyframe.length) {
    const header = firstKeyframe[at]!
    const type = (header >> 3) & 0x0f
    const extension = (header >> 2) & 1
    const hasSize = (header >> 1) & 1
    let cursor = at + 1 + extension
    let size = firstKeyframe.length - cursor
    if (hasSize) {
      size = 0
      for (let i = 0; i < 8; i++) {
        const byte = firstKeyframe[cursor++]!
        size |= (byte & 0x7f) << (i * 7)
        if (!(byte & 0x80)) break
      }
    }
    const end = cursor + size
    // OBU type 1: the sequence header. Profile 0, level 4.0 (8), main tier, 8-bit 4:2:0, as `VIDEO.av1Codec` asks.
    if (type === 1) return Uint8Array.from([0x81, (0 << 5) | 8, 0x0c, 0, ...firstKeyframe.subarray(at, end)])
    at = end
  }
  throw new MediaFormatError("av1 keyframe without a sequence header")
}

const OUTPUT_TIMESCALE = 90_000

interface Encoded {
  data: Uint8Array
  timestamp: number
  duration: number
  key: boolean
}

/** Encoded chunks (decode order, timestamps in microseconds) to muxer samples in the 90 kHz timescale. */
function toMuxSamples(chunks: readonly Encoded[], frameMicros: number): MuxSample[] {
  const ticks = (micros: number): number => Math.round((micros * OUTPUT_TIMESCALE) / 1_000_000)
  const decodeTimes = chunks.map((chunk) => chunk.timestamp).sort((a, b) => a - b)
  return chunks.map((chunk, i) => {
    const dts = decodeTimes[i]!
    const next = decodeTimes[i + 1]
    return {
      data: chunk.data,
      duration: Math.max(1, ticks(next !== undefined ? next - dts : chunk.duration || frameMicros)),
      ctsOffset: ticks(chunk.timestamp) - ticks(dts),
      keyframe: chunk.key,
    }
  })
}

/** Decode, drop, scale and re-encode the video track. Audio is not touched here. */
async function encodeVideo(
  source: ByteSource,
  track: Track,
  plan: Extract<VideoPlan, { action: "transcode" }>,
  config: VideoEncoderConfig,
  options: ProcessOptions,
): Promise<MuxTrack> {
  const frameMicros = 1_000_000 / plan.fps
  const chunks: Encoded[] = []
  // Written from the codec callbacks: an object, so the compiler does not narrow them to their first value.
  const state: { entry: Uint8Array | null; failure: unknown } = { entry: null, failure: null }

  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      chunks.push({ data, timestamp: chunk.timestamp, duration: chunk.duration ?? 0, key: chunk.type === "key" })
      const description = metadata?.decoderConfig?.description
      if (!state.entry && config.codec.startsWith("avc1") && description) {
        const bytes = descriptionBytes(description)
        state.entry = avcSampleEntry(plan.width, plan.height, bytes.slice())
      }
    },
    error: (error) => {
      state.failure = error
    },
  })
  encoder.configure(config)

  const canvas = new OffscreenCanvas(plan.width, plan.height)
  const context = canvas.getContext("2d")
  if (!context) throw new MediaFormatError("no 2d context to scale frames")
  let lastSlot = -1
  let lastKey = -Infinity

  const decoder = new VideoDecoder({
    output: (frame) => {
      try {
        // Frame-rate cap: one frame per output slot, with a quarter-frame tolerance for
        // timestamp jitter. A 60 fps source keeps every other frame; 30 fps or less keeps all.
        const slot = Math.floor((frame.timestamp + frameMicros / 4) / frameMicros)
        if (slot <= lastSlot || state.failure) return
        lastSlot = slot
        context.drawImage(frame, 0, 0, plan.width, plan.height)
        const scaled = new VideoFrame(canvas, { timestamp: frame.timestamp, duration: Math.round(frameMicros) })
        const keyFrame = frame.timestamp - lastKey >= VIDEO.keyframeIntervalSeconds * 1_000_000
        if (keyFrame) lastKey = frame.timestamp
        encoder.encode(scaled, { keyFrame })
        scaled.close()
      } finally {
        frame.close()
      }
    },
    error: (error) => {
      state.failure = error
    },
  })
  const decoderConfig: VideoDecoderConfig = { codec: track.codec!, codedWidth: track.width, codedHeight: track.height }
  if (track.description) decoderConfig.description = track.description
  decoder.configure(decoderConfig)

  try {
    // Presentation starts at the earliest composition time, whatever the edit list says.
    const base = Math.min(...track.samples.map((sample) => sample.cts))
    const micros = (ticks: number): number => Math.round((ticks * 1_000_000) / track.timescale)
    const firstKey = track.samples.findIndex((sample) => sample.keyframe)
    if (firstKey < 0) throw new MediaFormatError("video without a keyframe")
    const total = track.samples.length - firstKey
    for (let i = firstKey; i < track.samples.length; i++) {
      checkSignal(options.signal)
      if (state.failure) throw state.failure
      const sample = track.samples[i]!
      await drain(decoder, 4)
      await drain(encoder, 4)
      const data = await source.read(sample.offset, sample.size)
      decoder.decode(
        new EncodedVideoChunk({
          type: sample.keyframe ? "key" : "delta",
          timestamp: micros(sample.cts - base),
          duration: micros(sample.duration),
          data,
        }),
      )
      options.onProgress?.((0.95 * (i - firstKey + 1)) / total)
    }
    await decoder.flush()
    await encoder.flush()
    if (state.failure) throw state.failure
  } finally {
    if (decoder.state !== "closed") decoder.close()
    if (encoder.state !== "closed") encoder.close()
  }

  const first = chunks[0]
  if (!first) throw new MediaFormatError("the encoder wrote nothing")
  const entry = state.entry ?? (config.codec.startsWith("av01") ? av1SampleEntry(plan.width, plan.height, av1Config(first.data)) : null)
  if (!entry) throw new MediaFormatError("the encoder gave no avcC")
  return {
    kind: "video",
    timescale: OUTPUT_TIMESCALE,
    width: plan.width,
    height: plan.height,
    rotation: track.rotation,
    sampleEntry: entry,
    samples: toMuxSamples(chunks, frameMicros),
  }
}

/**
 * Prepare a video: transcode it when that pays, remux it otherwise, and keep
 * the original as is when nothing else works. Throws only for a cancel, a
 * video over the duration cap, or a bug: every codec or container failure
 * comes back as a `VideoResult` with its `motivo`.
 */
export async function processVideo(file: Blob, options: ProcessOptions): Promise<VideoResult> {
  checkSignal(options.signal)
  const source = blobSource(file)
  const keep = (motivo: KeepReason, width = 0, height = 0, duration = 0): VideoResult => ({ blob: file, width, height, duration, recoded: false, motivo })

  let movie: Movie
  try {
    movie = await readMovie(source)
  } catch (error) {
    if (!(error instanceof MediaFormatError)) throw error
    // Never the original with its metadata. A WebM this reader cannot rewrite goes
    // as is only when it carries no tags and no attachments; anything else is refused.
    const cabeca = await readBlob(file.slice(0, 4))
    if (eWebm(cabeca) && !(await webmComMetadados(file))) return keep(options.canTranscode ? "container" : "no-webcodecs")
    throw semSeguranca()
  }
  const video = movie.tracks.find((track) => track.kind === "video")
  const audio = movie.tracks.find((track) => track.kind === "audio")
  if (!video || video.samples.length === 0) throw semSeguranca()

  const duration = video.duration || movie.duration
  if (duration > options.maxSeconds) throw new Error("the video is too long", { cause: { max: options.maxSeconds } })
  const shown = displaySize(video, video.width, video.height)

  /**
   * The source without its metadata: only the video and audio samples, in a
   * fresh file. Never the original as is: when even that fails, refused.
   */
  const cleaned = async (motivo: KeepReason): Promise<VideoResult> => {
    // A source above the cap cannot go anyway: no point copying hundreds of megabytes.
    if (file.size > VIDEO_MAX_BYTES) throw new Error("the video is too large", { cause: { max: VIDEO_MAX_BYTES } })
    try {
      const parts = await remux(movie, source, options.signal)
      options.onProgress?.(1)
      return { blob: new Blob(parts as BlobPart[], { type: "video/mp4" }), ...shown, duration, recoded: false, motivo }
    } catch (error) {
      if (error instanceof MediaFormatError) throw semSeguranca()
      throw error
    }
  }

  if (options.original) return cleaned("requested")
  if (!options.canTranscode) return cleaned("no-webcodecs")
  // Sound this file writer cannot copy: the video cannot be rewritten without its metadata.
  if (audio && !copyableAudio(audio)) throw semSeguranca()

  const plan = planVideo({
    width: video.width,
    height: video.height,
    fps: video.samples.length / Math.max(0.001, duration),
    duration,
    bytes: file.size,
    videoCodec: video.fourcc,
    hasAudio: audio !== undefined,
  })
  if (plan.action === "remux") return cleaned("already-small")

  try {
    if (!video.codec) return cleaned("decoder")
    const decoderConfig: VideoDecoderConfig = { codec: video.codec, codedWidth: video.width, codedHeight: video.height }
    if (video.description) decoderConfig.description = video.description
    const { supported } = await VideoDecoder.isConfigSupported(decoderConfig)
    if (!supported) return cleaned("decoder")

    const audioSamples = audio ? await readSamples(source, audio, options.signal) : null
    let bitrate = plan.bitrate
    // One retry at a lower bitrate if the encoder overshot the cap: encoders aim, they do not promise.
    for (let attempt = 0; attempt < 2; attempt++) {
      const config = await chooseEncoder(plan.width, plan.height, plan.fps, bitrate, file.size > VIDEO_MAX_BYTES)
      if (!config) return cleaned("encoder")
      const videoTrack = await encodeVideo(source, video, { ...plan, bitrate }, config, options)
      const tracks = audio && audioSamples ? [videoTrack, audioMuxTrack(audio, audioSamples)] : [videoTrack]
      const blob = new Blob(muxMp4(tracks) as BlobPart[], { type: "video/mp4" })
      if (blob.size > VIDEO_MAX_BYTES) {
        bitrate = Math.floor(bitrate * 0.9 * (VIDEO_MAX_BYTES / blob.size))
        continue
      }
      // Never send a copy heavier than the source when the source would fit.
      if (blob.size >= file.size && file.size <= VIDEO_MAX_BYTES) return cleaned("already-small")
      options.onProgress?.(1)
      return { blob, ...displaySize(video, plan.width, plan.height), duration, recoded: true }
    }
    return cleaned("failed")
  } catch (error) {
    if (options.signal?.aborted) throw new Error("the video compression was cancelled")
    return cleaned("failed")
  }
}
