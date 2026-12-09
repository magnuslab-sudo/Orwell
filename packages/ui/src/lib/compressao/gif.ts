/**
 * An animated GIF as an MP4 video.
 *
 * GIF is a poor video codec: 256 colours per frame, no motion prediction.
 * The same seconds as H.264 weigh about a tenth, and they still animate,
 * where a GIF over its cap would freeze. `ImageDecoder` gives the composed
 * frames with their durations, `VideoEncoder` writes H.264, the in-house
 * muxer writes the file. No audio, and the receiver loops it.
 *
 * Returns `null` whenever it cannot do better than the GIF (no `ImageDecoder`,
 * no H.264 encoder, a codec failure, an output not smaller): the caller then
 * treats the GIF like any image, as before.
 */

import { GIF } from "./config.js"
import { gifBitrate, targetDimensions } from "./decisions.js"
import { avcSampleEntry, muxMp4, type MuxSample } from "./mp4Writer.js"
import { chooseEncoder, descriptionBytes, hasWebCodecs, type VideoResult } from "./transcode.js"

/** Browsers draw frames shorter than this at 100 ms: so does this. */
const MIN_FRAME_MICROS = 20_000
const SLOW_FRAME_MICROS = 100_000
const TIMESCALE = 90_000

export async function gifToVideo(
  bytes: Uint8Array,
  options: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
): Promise<VideoResult | null> {
  if (typeof ImageDecoder !== "function" || !hasWebCodecs()) return null
  let decoder: ImageDecoder | null = null
  let encoder: VideoEncoder | null = null
  try {
    if (!(await ImageDecoder.isTypeSupported("image/gif"))) return null
    decoder = new ImageDecoder({ data: bytes, type: "image/gif" })
    // Both: the track list comes first, the frame count is final only once every byte is read.
    await decoder.tracks.ready
    await decoder.completed
    const frames = decoder.tracks.selectedTrack?.frameCount ?? 0
    if (frames < 2) return null

    const first = (await decoder.decode({ frameIndex: 0 })).image
    const size = targetDimensions(first.displayWidth, first.displayHeight, GIF.maxLongEdge, true)
    first.close()

    // The average frame rate, for the bitrate; frames keep their own durations.
    let total = 0
    const durations: number[] = []
    for (let i = 0; i < frames; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      const duration = image.duration ?? 0
      durations.push(duration < MIN_FRAME_MICROS ? SLOW_FRAME_MICROS : duration)
      total += durations[i]!
      image.close()
    }
    const fps = Math.max(1, (frames * 1_000_000) / total)
    const config = await chooseEncoder(size.width, size.height, Math.min(30, fps), gifBitrate(size.width, size.height, fps), false)
    if (!config) return null

    const chunks: { data: Uint8Array; key: boolean }[] = []
    const state: { entry: Uint8Array | null; failure: unknown } = { entry: null, failure: null }
    encoder = new VideoEncoder({
      output: (chunk, metadata) => {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        chunks.push({ data, key: chunk.type === "key" })
        const description = metadata?.decoderConfig?.description
        if (!state.entry && description) {
          const view = descriptionBytes(description)
          state.entry = avcSampleEntry(size.width, size.height, view.slice())
        }
      },
      error: (error) => {
        state.failure = error
      },
    })
    encoder.configure(config)

    const canvas = new OffscreenCanvas(size.width, size.height)
    const context = canvas.getContext("2d")
    if (!context) return null
    let timestamp = 0
    let lastKey = -Infinity
    for (let i = 0; i < frames; i++) {
      if (options.signal?.aborted) throw new Error("the video compression was cancelled")
      if (state.failure) return null
      const { image } = await decoder.decode({ frameIndex: i })
      // H.264 has no transparency: transparent pixels go white, as on a light page.
      context.fillStyle = "#fff"
      context.fillRect(0, 0, size.width, size.height)
      context.drawImage(image, 0, 0, size.width, size.height)
      image.close()
      const frame = new VideoFrame(canvas, { timestamp, duration: durations[i]! })
      const keyFrame = timestamp - lastKey >= 2_000_000
      if (keyFrame) lastKey = timestamp
      encoder.encode(frame, { keyFrame })
      frame.close()
      timestamp += durations[i]!
      options.onProgress?.((0.95 * (i + 1)) / frames)
    }
    await encoder.flush()
    if (state.failure || !state.entry || chunks.length !== frames) return null

    const samples: MuxSample[] = chunks.map((chunk, i) => ({
      data: chunk.data,
      duration: Math.max(1, Math.round((durations[i]! * TIMESCALE) / 1_000_000)),
      keyframe: chunk.key,
    }))
    const blob = new Blob(muxMp4([{ kind: "video", timescale: TIMESCALE, width: size.width, height: size.height, sampleEntry: state.entry, samples }]) as BlobPart[], {
      type: "video/mp4",
    })
    if (blob.size >= bytes.length) return null
    options.onProgress?.(1)
    return { blob, width: size.width, height: size.height, duration: total / 1_000_000, recoded: true }
  } catch (error) {
    if (options.signal?.aborted) throw error
    return null
  } finally {
    decoder?.close()
    if (encoder && encoder.state !== "closed") encoder.close()
  }
}
