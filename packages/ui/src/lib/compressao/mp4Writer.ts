/**
 * A minimal MP4 muxer: enough to write what this app sends, nothing more.
 *
 * One video track and at most one audio track, every sample in memory (the
 * output is capped at `VIDEO_MAX_BYTES`), `moov` before `mdat` ("faststart",
 * so a player knows the whole file before the first sample), samples
 * interleaved in half-second chunks. No `udta`, no `meta`, every creation
 * and modification time at zero: the file says what it plays and nothing
 * about where, when or on what it was made.
 *
 * Box layouts follow ISO/IEC 14496-12 (ISOBMFF) and 14496-15 (AVC/HEVC).
 */

import { concat } from "./bytes.js"

const encoder = (type: string): number[] => [...type].map((c) => c.charCodeAt(0) & 0xff)


/** A box: 32-bit size, four-character type, payload. */
export function box(type: string, ...payload: Uint8Array[]): Uint8Array {
  const body = concat(payload)
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(encoder(type), 4)
  out.set(body, 8)
  return out
}

/** A full box: a box whose payload starts with a version byte and 24 bits of flags. */
export function fullBox(type: string, version: number, flags: number, ...payload: Uint8Array[]): Uint8Array {
  return box(type, Uint8Array.of(version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff), ...payload)
}

/** Big-endian fields, written in order. */
class Fields {
  readonly #bytes: number[] = []
  u8(n: number): this {
    this.#bytes.push(n & 0xff)
    return this
  }
  u16(n: number): this {
    return this.u8(n >> 8).u8(n)
  }
  u32(n: number): this {
    return this.u8(n >>> 24).u8(n >>> 16).u8(n >>> 8).u8(n)
  }
  zeros(count: number): this {
    for (let i = 0; i < count; i++) this.#bytes.push(0)
    return this
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.#bytes)
  }
}

export type Rotation = 0 | 90 | 180 | 270

/** The tkhd/mvhd transformation matrix for a clockwise rotation, in 16.16 and 2.30 fixed point. */
function matrix(rotation: Rotation, width: number, height: number): Uint8Array {
  const one = 0x00010000
  const minus = 0xffff0000
  const [a, b, c, d, x, y] =
    rotation === 90
      ? [0, one, minus, 0, height * one, 0]
      : rotation === 180
        ? [minus, 0, 0, minus, width * one, height * one]
        : rotation === 270
          ? [0, minus, one, 0, 0, width * one]
          : [one, 0, 0, one, 0, 0]
  return new Fields().u32(a).u32(b).u32(0).u32(c).u32(d).u32(0).u32(x >>> 0).u32(y >>> 0).u32(0x40000000).bytes()
}

/** A visual sample entry (`avc1`, `hvc1`, `av01`...) with its child boxes (codec configuration, colour, aspect). */
export function visualSampleEntry(fourcc: string, width: number, height: number, ...children: Uint8Array[]): Uint8Array {
  const fixed = new Fields()
    .zeros(6)
    .u16(1) // data_reference_index
    .zeros(16) // pre_defined, reserved
    .u16(width)
    .u16(height)
    .u32(0x00480000) // 72 dpi
    .u32(0x00480000)
    .u32(0)
    .u16(1) // frame_count
    .zeros(32) // compressorname: empty on purpose, it names the encoder
    .u16(0x0018) // depth
    .u16(0xffff) // pre_defined = -1
    .bytes()
  return box(fourcc, fixed, ...children)
}

export function avcSampleEntry(width: number, height: number, avcC: Uint8Array): Uint8Array {
  return visualSampleEntry("avc1", width, height, box("avcC", avcC))
}

export function av1SampleEntry(width: number, height: number, av1C: Uint8Array): Uint8Array {
  return visualSampleEntry("av01", width, height, box("av1C", av1C))
}

/**
 * An audio sample entry, version 0, around the codec configuration box
 * copied from the source (`esds` for AAC, `dOps` for Opus). QuickTime's
 * version 1 and 2 sound entries are not written: MP4 players need not read them.
 */
export function audioSampleEntry(fourcc: string, channels: number, sampleRate: number, configBox: Uint8Array): Uint8Array {
  const fixed = new Fields()
    .zeros(6)
    .u16(1)
    .zeros(8)
    .u16(channels)
    .u16(16)
    .u32(0)
    .u32(sampleRate <= 0xffff ? sampleRate * 0x10000 : 0)
    .bytes()
  return box(fourcc, fixed, configBox)
}

export interface MuxSample {
  data: Uint8Array
  /** In the track timescale. */
  duration: number
  /** Presentation minus decode time, in the track timescale. */
  ctsOffset?: number
  keyframe: boolean
}

export interface MuxTrack {
  kind: "video" | "audio"
  timescale: number
  /** A complete sample entry box, from `visualSampleEntry`, `avcSampleEntry` or `audioSampleEntry`. */
  sampleEntry: Uint8Array
  /** Video only: coded size and the rotation the player applies. */
  width?: number
  height?: number
  rotation?: Rotation
  /** The media time where presentation starts, in the track timescale (AAC priming). */
  editMediaTime?: number
  samples: readonly MuxSample[]
}

const MOVIE_TIMESCALE = 1000
/** Samples are grouped in chunks of about this long, and chunks of both tracks are interleaved by time. */
const CHUNK_SECONDS = 0.5

interface Chunk {
  track: number
  first: number
  count: number
  start: number
  offset: number
}

function chunksOf(tracks: readonly MuxTrack[]): Chunk[] {
  const chunks: Chunk[] = []
  tracks.forEach((track, index) => {
    let time = 0
    let current: Chunk | null = null
    track.samples.forEach((sample, i) => {
      if (!current || time - current.start * track.timescale >= CHUNK_SECONDS * track.timescale) {
        current = { track: index, first: i, count: 0, start: time / track.timescale, offset: 0 }
        chunks.push(current)
      }
      current.count++
      time += sample.duration
    })
  })
  return chunks.sort((a, b) => a.start - b.start || a.track - b.track)
}

function trackDuration(track: MuxTrack): number {
  return track.samples.reduce((total, sample) => total + sample.duration, 0)
}

/** Presentation length in the movie timescale, after the edit. */
function presentedDuration(track: MuxTrack): number {
  return Math.round(((trackDuration(track) - (track.editMediaTime ?? 0)) * MOVIE_TIMESCALE) / track.timescale)
}

function sampleTable(track: MuxTrack, chunks: readonly Chunk[]): Uint8Array {
  const samples = track.samples

  // stts: runs of equal durations.
  const stts: [number, number][] = []
  for (const sample of samples) {
    const last = stts[stts.length - 1]
    if (last && last[1] === sample.duration) last[0]++
    else stts.push([1, sample.duration])
  }
  const sttsFields = new Fields().u32(stts.length)
  for (const [count, delta] of stts) sttsFields.u32(count).u32(delta)

  const boxes: Uint8Array[] = [
    fullBox("stsd", 0, 0, new Fields().u32(1).bytes(), track.sampleEntry),
    fullBox("stts", 0, 0, sttsFields.bytes()),
  ]

  // ctts: only when some sample is presented at another time than decoded.
  if (samples.some((sample) => (sample.ctsOffset ?? 0) !== 0)) {
    const runs: [number, number][] = []
    for (const sample of samples) {
      const offset = sample.ctsOffset ?? 0
      const last = runs[runs.length - 1]
      if (last && last[1] === offset) last[0]++
      else runs.push([1, offset])
    }
    const negative = runs.some(([, offset]) => offset < 0)
    const fields = new Fields().u32(runs.length)
    for (const [count, offset] of runs) fields.u32(count).u32(offset >>> 0)
    boxes.push(fullBox("ctts", negative ? 1 : 0, 0, fields.bytes()))
  }

  // stsc: runs of chunks with the same sample count.
  const stsc = new Fields()
  let runs = 0
  let previous = -1
  chunks.forEach((chunk, index) => {
    if (chunk.count === previous) return
    stsc.u32(index + 1).u32(chunk.count).u32(1)
    previous = chunk.count
    runs++
  })
  boxes.push(fullBox("stsc", 0, 0, new Fields().u32(runs).bytes(), stsc.bytes()))

  const stsz = new Fields().u32(0).u32(samples.length)
  for (const sample of samples) stsz.u32(sample.data.length)
  boxes.push(fullBox("stsz", 0, 0, stsz.bytes()))

  const stco = new Fields().u32(chunks.length)
  for (const chunk of chunks) stco.u32(chunk.offset)
  boxes.push(fullBox("stco", 0, 0, stco.bytes()))

  if (!samples.every((sample) => sample.keyframe)) {
    const keys = samples.flatMap((sample, i) => (sample.keyframe ? [i + 1] : []))
    const stss = new Fields().u32(keys.length)
    for (const key of keys) stss.u32(key)
    boxes.push(fullBox("stss", 0, 0, stss.bytes()))
  }
  return box("stbl", ...boxes)
}

function trak(track: MuxTrack, id: number, chunks: readonly Chunk[]): Uint8Array {
  const video = track.kind === "video"
  const width = track.width ?? 0
  const height = track.height ?? 0
  const tkhd = fullBox(
    "tkhd",
    0,
    3, // enabled, in movie
    new Fields()
      .u32(0) // creation_time
      .u32(0) // modification_time
      .u32(id)
      .u32(0)
      .u32(presentedDuration(track))
      .zeros(8)
      .u16(0) // layer
      .u16(0) // alternate_group
      .u16(video ? 0 : 0x0100) // volume
      .u16(0)
      .bytes(),
    matrix(track.rotation ?? 0, width, height),
    new Fields().u32(width * 0x10000).u32(height * 0x10000).bytes(),
  )
  const parts: Uint8Array[] = [tkhd]
  if (track.editMediaTime) {
    const elst = new Fields().u32(1).u32(presentedDuration(track)).u32(track.editMediaTime).u16(1).u16(0).bytes()
    parts.push(box("edts", fullBox("elst", 0, 0, elst)))
  }
  const mdhd = fullBox(
    "mdhd",
    0,
    0,
    new Fields().u32(0).u32(0).u32(track.timescale).u32(trackDuration(track)).u16(0x55c4).u16(0).bytes(), // language "und"
  )
  const name = video ? "VideoHandler" : "SoundHandler"
  const hdlr = fullBox(
    "hdlr",
    0,
    0,
    new Fields().u32(0).bytes(),
    Uint8Array.from(encoder(video ? "vide" : "soun")),
    new Uint8Array(12),
    Uint8Array.from([...encoder(name), 0]),
  )
  const header = video ? fullBox("vmhd", 0, 1, new Uint8Array(8)) : fullBox("smhd", 0, 0, new Uint8Array(4))
  const dinf = box("dinf", fullBox("dref", 0, 0, new Fields().u32(1).bytes(), fullBox("url ", 0, 1)))
  parts.push(box("mdia", mdhd, hdlr, box("minf", header, dinf, sampleTable(track, chunks))))
  return box("trak", ...parts)
}

function moov(tracks: readonly MuxTrack[], chunks: readonly Chunk[]): Uint8Array {
  const duration = Math.max(0, ...tracks.map(presentedDuration))
  const mvhd = fullBox(
    "mvhd",
    0,
    0,
    new Fields()
      .u32(0)
      .u32(0)
      .u32(MOVIE_TIMESCALE)
      .u32(duration)
      .u32(0x00010000) // rate 1.0
      .u16(0x0100) // volume 1.0
      .zeros(10)
      .bytes(),
    matrix(0, 0, 0),
    new Fields().zeros(24).u32(tracks.length + 1).bytes(),
  )
  return box("moov", mvhd, ...tracks.map((track, i) => trak(track, i + 1, chunks.filter((chunk) => chunk.track === i))))
}

/**
 * The file, as parts ready for a `Blob` (no copy of the sample data).
 * Throws above 4 GiB, which nothing here comes near: offsets are 32-bit.
 */
export function muxMp4(tracks: readonly MuxTrack[]): Uint8Array[] {
  const brands = ["isom", "iso2", "mp41", ...(tracks.some((t) => t.sampleEntry[4] === 0x61 && t.sampleEntry[5] === 0x76 && t.sampleEntry[6] === 0x30) ? ["av01"] : [])]
  const ftyp = box("ftyp", Uint8Array.from(encoder("isom")), new Fields().u32(0x200).bytes(), Uint8Array.from(brands.flatMap(encoder)))
  const chunks = chunksOf(tracks)

  // The moov size does not depend on the offsets it holds: measure it, then fill them in.
  const head = ftyp.length + moov(tracks, chunks).length + 8
  let at = head
  const data: Uint8Array[] = []
  for (const chunk of chunks) {
    chunk.offset = at
    const samples = tracks[chunk.track]!.samples
    for (let i = chunk.first; i < chunk.first + chunk.count; i++) {
      const sample = samples[i]!.data
      data.push(sample)
      at += sample.length
    }
  }
  if (at > 0xffffffff) throw new RangeError("mp4 output above 4 GiB")
  const mdatHeader = new Uint8Array(8)
  new DataView(mdatHeader.buffer).setUint32(0, at - head + 8)
  mdatHeader.set(encoder("mdat"), 4)
  return [ftyp, moov(tracks, chunks), mdatHeader, ...data]
}
