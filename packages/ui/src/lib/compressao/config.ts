/**
 * Every threshold of media compression at upload, in one place.
 *
 * The byte caps that the WIRE imposes are not here: they belong to the
 * protocol (`VIDEO_MAX_BYTES`, `VIDEO_MAX_SEGUNDOS`) and to the image budgets
 * (`IMAGE_BUDGETS` in `lib/images.ts`). What lives here is how hard we try to
 * fit under them: sizes, qualities, bitrates. Changing a number here changes
 * what people send; changing a cap changes what other clients accept.
 */

import { VIDEO_MAX_BYTES } from "@enclave/protocol"

export const IMAGE = {
  /**
   * The long edge of a photo in a message or a post, in pixels. 2048 is a
   * full-screen photo on a dense phone or a laptop, and still fits the 400 KB
   * cap at a WebP quality that shows no artefacts on faces. Avatars, icons,
   * link thumbnails and video posters keep their smaller sides (`IMAGE_BUDGETS`).
   */
  maxLongEdge: 2048,
  /**
   * The quality ladder, tried in order at each size. Stepping down quality
   * costs less than stepping down size: a sharp face with mild artefacts reads
   * better than a clean thumbnail.
   */
  qualities: [0.82, 0.72, 0.62, 0.52, 0.42] as const,
  /** How many times the long edge may be halved when the ladder runs out. */
  maxHalvings: 3,
  /**
   * A PNG with transparency is kept as PNG (redrawn, never as JPEG, which
   * would paint the transparent pixels black) when it is at most this size and
   * the engine has no WebP encoder. Above it a PNG photo would be larger than
   * the cap ever allows, so it goes to JPEG over white.
   */
  pngWithAlphaMaxBytes: 256 * 1024,
  /**
   * AVIF is off on purpose, even where the canvas can write it. The protocol
   * accepts image thumbnails and video posters only as WebP, JPEG, PNG or GIF
   * (`PosterDoVideo`, `PinnedAttachment.thumbnail`), and receivers on older
   * engines cannot decode AVIF. The decision function supports it so turning
   * it on is one line here, after the protocol and the receivers are ready.
   */
  avifAllowed: false,
} as const

export const VIDEO = {
  /** The long edge of the output, in pixels: 1080p, landscape or portrait. */
  maxLongEdge: 1920,
  /** Smaller long edges, tried in order when the size budget cannot pay for 1080p. */
  longEdgeSteps: [1920, 1280, 960, 640] as const,
  /** Frames per second of the output. A 60 fps phone video keeps every other frame. */
  maxFps: 30,
  /**
   * Quality target, in bits per pixel per frame. 0.08 gives ~5 Mbit/s at
   * 1080p30 for H.264, which is what streaming sites use for the same size.
   */
  bitsPerPixel: 0.08,
  /**
   * The floor, in bits per pixel per frame, under which a size is not worth
   * keeping: below it the next smaller long edge looks better.
   */
  minBitsPerPixel: 0.03,
  /** Absolute floor and ceiling of the video bitrate, in bit/s. */
  minBitrate: 400_000,
  maxBitrate: 6_000_000,
  /**
   * The share of `VIDEO_MAX_BYTES` the output aims at. The encoder overshoots
   * its target by a few percent, and the container costs bytes too.
   */
  sizeMargin: 0.88,
  /** The output size we aim at, in bytes: `VIDEO_MAX_BYTES` times `sizeMargin`. */
  targetBytes: Math.floor(VIDEO_MAX_BYTES * 0.88),
  /**
   * A source already this good passes as is (remuxed without metadata): H.264,
   * at most `maxLongEdge` and `maxFps`, and a bitrate at most this many times
   * the bitrate we would choose. Recoding it would lose quality for little.
   */
  passThroughBitrateFactor: 1.15,
  /** A keyframe at least this often, in seconds: seeking stays quick. */
  keyframeIntervalSeconds: 2,
  /**
   * The audio bitrate counted in the budget, in bit/s. Audio is copied from
   * the source as is (AAC or Opus), so this is an estimate for planning, not
   * an encoder setting.
   */
  audioBitrate: 128_000,
  /**
   * The largest file accepted as INPUT when this device can transcode: 1 GiB,
   * a 90 s 4K phone video with room to spare. The OUTPUT still respects
   * `VIDEO_MAX_BYTES`. When this device cannot transcode, the input cap is
   * `VIDEO_MAX_BYTES` itself, since the original is what goes.
   */
  maxInputBytes: 1024 * 1024 * 1024,
  /**
   * H.264 encoder profiles, best first: High, Main, Constrained Baseline, all
   * at level 4.0 (1920x1080 at 30 fps). AV1 is last, and only used when the
   * original does not fit the cap: many receivers cannot play AV1 yet.
   */
  encoderCodecs: ["avc1.640028", "avc1.4d0028", "avc1.42e028"] as const,
  av1Codec: "av01.0.08M.08",
} as const

export const GIF = {
  /**
   * An animated GIF heavier than this becomes an MP4 video, where the engine
   * can encode one. A GIF is a poor video codec: the same seconds as H.264
   * weigh about a tenth. Under this, the GIF stays a GIF (simpler, and it
   * plays everywhere as an image).
   */
  toVideoAboveBytes: 512 * 1024,
  /** The long edge of a GIF turned into video. GIFs are small; this only guards against giant ones. */
  maxLongEdge: 1280,
  /** Bitrate for a GIF turned into video, in bits per pixel per frame. Flat colours need little. */
  bitsPerPixel: 0.06,
} as const
