import { VIDEO_MAX_BYTES } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { GIF, IMAGE, VIDEO } from "./config.js"
import { chooseImageFormat, planVideo, qualityPlan, shouldConvertGif, targetDimensions } from "./decisions.js"

describe("targetDimensions", () => {
  it("shrinks the long edge and keeps the aspect", () => {
    expect(targetDimensions(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 })
    expect(targetDimensions(3000, 4000, 2048)).toEqual({ width: 1536, height: 2048 })
  })

  it("never upscales", () => {
    expect(targetDimensions(1000, 800, 2048)).toEqual({ width: 1000, height: 800 })
  })

  it("rounds to even sides for video, still never above the source", () => {
    expect(targetDimensions(1919, 1081, 1920, true)).toEqual({ width: 1918, height: 1080 })
    expect(targetDimensions(4032, 3024, 1920, true)).toEqual({ width: 1920, height: 1440 })
    expect(targetDimensions(3, 1, 1920, true)).toEqual({ width: 2, height: 2 })
  })
})

describe("chooseImageFormat", () => {
  it("prefers WebP where the engine writes it", () => {
    expect(chooseImageFormat({ webp: true, avif: false, hasAlpha: false, bytes: 5_000_000 })).toBe("image/webp")
  })

  it("does not pick AVIF while the config keeps it off", () => {
    expect(IMAGE.avifAllowed).toBe(false)
    expect(chooseImageFormat({ webp: true, avif: true, hasAlpha: false, bytes: 1 })).toBe("image/webp")
  })

  it("keeps a small PNG with transparency as PNG when there is no WebP", () => {
    expect(chooseImageFormat({ webp: false, avif: false, hasAlpha: true, bytes: 100_000 })).toBe("image/png")
  })

  it("falls back to JPEG for a large image or one without transparency", () => {
    expect(chooseImageFormat({ webp: false, avif: false, hasAlpha: true, bytes: IMAGE.pngWithAlphaMaxBytes + 1 })).toBe("image/jpeg")
    expect(chooseImageFormat({ webp: false, avif: false, hasAlpha: false, bytes: 10_000 })).toBe("image/jpeg")
  })
})

describe("qualityPlan", () => {
  it("starts at the size that fits the long edge, walks the ladder, then halves", () => {
    const plan = qualityPlan(4096, 2048)
    expect(plan[0]).toEqual({ scale: 0.5, quality: IMAGE.qualities[0] })
    expect(plan).toHaveLength((IMAGE.maxHalvings + 1) * IMAGE.qualities.length)
    expect(plan[IMAGE.qualities.length]).toEqual({ scale: 0.25, quality: IMAGE.qualities[0] })
  })

  it("does not upscale a small image", () => {
    expect(qualityPlan(800, 2048)[0]?.scale).toBe(1)
  })
})

describe("planVideo", () => {
  const base = { fps: 30, duration: 10, videoCodec: "avc1", hasAudio: true }

  it("transcodes a 4K 60 fps HEVC phone video to 1080p30 within the bitrate bounds", () => {
    const plan = planVideo({ ...base, width: 3840, height: 2160, fps: 60, duration: 30, bytes: 200_000_000, videoCodec: "hvc1" })
    expect(plan.action).toBe("transcode")
    if (plan.action !== "transcode") return
    expect(plan).toMatchObject({ width: 1920, height: 1080, fps: 30 })
    expect(plan.bitrate).toBeGreaterThanOrEqual(VIDEO.minBitrate)
    expect(plan.bitrate).toBeLessThanOrEqual(VIDEO.maxBitrate)
  })

  it("keeps a portrait video portrait", () => {
    const plan = planVideo({ ...base, width: 2160, height: 3840, bytes: 80_000_000 })
    expect(plan).toMatchObject({ action: "transcode", width: 1080, height: 1920 })
  })

  it("passes through an H.264 720p30 video at a modest bitrate", () => {
    const bytes = (2_000_000 * 10) / 8
    expect(planVideo({ ...base, width: 1280, height: 720, bytes }).action).toBe("remux")
  })

  it("never passes through a codec other receivers may not play", () => {
    const bytes = (2_000_000 * 10) / 8
    expect(planVideo({ ...base, width: 1280, height: 720, bytes, videoCodec: "hvc1" }).action).toBe("transcode")
  })

  it("plans a 90 s 1080p video under the wire cap, audio included", () => {
    const plan = planVideo({ ...base, width: 1920, height: 1080, duration: 90, bytes: 300_000_000 })
    expect(plan.action).toBe("transcode")
    if (plan.action !== "transcode") return
    const estimado = ((plan.bitrate + VIDEO.audioBitrate) * 90) / 8
    expect(estimado).toBeLessThanOrEqual(VIDEO_MAX_BYTES * VIDEO.sizeMargin)
  })

  it("steps the size down when the budget cannot pay for 1080p", () => {
    const plan = planVideo({ ...base, width: 1920, height: 1080, fps: 30, duration: 90, bytes: 300_000_000, budgetBytes: 8_000_000 })
    expect(plan.action).toBe("transcode")
    if (plan.action !== "transcode") return
    expect(Math.max(plan.width, plan.height)).toBeLessThan(1920)
  })
})

describe("shouldConvertGif", () => {
  it("turns only a heavy animated GIF into video", () => {
    expect(shouldConvertGif(GIF.toVideoAboveBytes + 1, 12)).toBe(true)
    expect(shouldConvertGif(GIF.toVideoAboveBytes + 1, 1)).toBe(false)
    expect(shouldConvertGif(100_000, 12)).toBe(false)
  })
})
