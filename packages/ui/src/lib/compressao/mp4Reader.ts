/**
 * A minimal MP4 and QuickTime (MOV) demuxer.
 *
 * Reads what transcoding needs and nothing else: the tracks, their codec
 * configuration, and where every sample is, from the `moov` box. Sample
 * bytes are read later, one sample at a time, from a `ByteSource`, so a 500 MB
 * phone video never sits in memory whole.
 *
 * Not supported, on purpose: fragmented MP4 (`moof`, written by some screen
 * recorders and by `MediaRecorder`) and multiple sample descriptions per
 * track. Those throw `MediaFormatError`, and the caller keeps the original.
 *
 * Box layouts follow ISO/IEC 14496-12 and 14496-15, and Apple's QuickTime
 * File Format for the version 1 and 2 sound descriptions.
 */

import { readBlob } from "./bytes.js"

/**
 * The file is not an MP4 this module can read. Always caught by
 * `prepararVideo`, which keeps the original and says why: never shown as is.
 */
export class MediaFormatError extends Error {
  override name = "MediaFormatError"
}

export interface ByteSource {
  size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

export function bytesSource(bytes: Uint8Array): ByteSource {
  return { size: bytes.length, read: async (offset, length) => bytes.subarray(offset, offset + length) }
}

/**
 * A `Blob` as a source, with a read-ahead window: samples are small and
 * consecutive, and one `arrayBuffer()` per sample would cost a round trip each.
 */
export function blobSource(blob: Blob, windowBytes = 4 * 1024 * 1024): ByteSource {
  let start = 0
  let window: Uint8Array = new Uint8Array(0)
  return {
    size: blob.size,
    async read(offset, length) {
      if (offset < start || offset + length > start + window.length) {
        start = offset
        window = await readBlob(blob.slice(offset, offset + Math.max(length, windowBytes)))
      }
      return window.subarray(offset - start, offset - start + length)
    },
  }
}

export interface Sample {
  /** Absolute byte offset in the file. */
  offset: number
  size: number
  /** Decode and presentation times, and duration, in the track timescale. */
  dts: number
  cts: number
  duration: number
  keyframe: boolean
}

export interface Track {
  id: number
  kind: "video" | "audio" | "other"
  /** The sample entry type: "avc1", "hvc1", "mp4a", "Opus"... */
  fourcc: string
  /** The WebCodecs codec string, or null when this module does not know how to name it. */
  codec: string | null
  /** The codec configuration payload WebCodecs wants (avcC, hvcC, av1C). */
  description?: Uint8Array
  /** The child boxes of the sample entry, whole: avcC/hvcC/colr/pasp for video, esds/dOps for audio. */
  entryChildren: Uint8Array[]
  timescale: number
  /** Seconds. */
  duration: number
  /** Video: coded size and the clockwise rotation the player applies. */
  width: number
  height: number
  rotation: 0 | 90 | 180 | 270
  /** Audio. */
  channels: number
  sampleRate: number
  /** The media time where presentation starts, in the track timescale (0 when no edit list). */
  editMediaTime: number
  samples: Sample[]
}

export interface Movie {
  /** Seconds. */
  duration: number
  tracks: Track[]
}

/* Box walking ----------------------------------------------------------- */

interface BoxRef {
  type: string
  /** Where the box starts, header included. */
  at: number
  /** Payload start and end, header excluded. */
  start: number
  end: number
}

class Reader {
  readonly bytes: Uint8Array
  readonly view: DataView
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  u8(at: number): number {
    this.#check(at, 1)
    return this.view.getUint8(at)
  }
  u16(at: number): number {
    this.#check(at, 2)
    return this.view.getUint16(at)
  }
  u32(at: number): number {
    this.#check(at, 4)
    return this.view.getUint32(at)
  }
  i32(at: number): number {
    this.#check(at, 4)
    return this.view.getInt32(at)
  }
  u64(at: number): number {
    return this.u32(at) * 2 ** 32 + this.u32(at + 4)
  }
  i64(at: number): number {
    this.#check(at, 8)
    return Number(this.view.getBigInt64(at))
  }
  type(at: number): string {
    this.#check(at, 4)
    return String.fromCharCode(...this.bytes.subarray(at, at + 4))
  }
  #check(at: number, length: number): void {
    if (at < 0 || at + length > this.bytes.length) throw new MediaFormatError("mp4 box runs past its parent")
  }

  /** The child boxes between `start` and `end`. */
  children(start: number, end: number): BoxRef[] {
    const found: BoxRef[] = []
    let at = start
    while (at + 8 <= end) {
      let size = this.u32(at)
      const type = this.type(at + 4)
      let header = 8
      if (size === 1) {
        size = this.u64(at + 8)
        header = 16
      } else if (size === 0) {
        size = end - at
      }
      if (size < header || at + size > end) throw new MediaFormatError("mp4 box runs past its parent")
      found.push({ type, at, start: at + header, end: at + size })
      at += size
    }
    return found
  }

  child(parent: BoxRef, type: string): BoxRef | undefined {
    return this.children(parent.start, parent.end).find((ref) => ref.type === type)
  }

  path(parent: BoxRef, ...types: string[]): BoxRef | undefined {
    let current: BoxRef | undefined = parent
    for (const type of types) {
      if (!current) return undefined
      current = this.child(current, type)
    }
    return current
  }

  /** The whole box, header included, as a copy. */
  whole(ref: BoxRef): Uint8Array {
    return this.bytes.slice(ref.at, ref.end)
  }
}

/* Codec strings --------------------------------------------------------- */

const hex2 = (n: number): string => n.toString(16).padStart(2, "0")
const dec2 = (n: number): string => String(n).padStart(2, "0")

/** "avc1.PPCCLL" from an avcC payload: profile, constraint flags, level. */
export function codecFromAvcC(fourcc: string, avcC: Uint8Array): string {
  if (avcC.length < 4) throw new MediaFormatError("avcC too short")
  return `${fourcc}.${hex2(avcC[1]!)}${hex2(avcC[2]!)}${hex2(avcC[3]!)}`
}

/** The HEVC codec string of ISO/IEC 14496-15 annex E, from an hvcC payload. */
export function codecFromHvcC(fourcc: string, hvcC: Uint8Array): string {
  if (hvcC.length < 13) throw new MediaFormatError("hvcC too short")
  const r = new Reader(hvcC)
  const first = hvcC[1]!
  const space = ["", "A", "B", "C"][first >> 6]!
  const tier = first & 0x20 ? "H" : "L"
  const profile = first & 0x1f
  // The compatibility flags are written in reverse bit order.
  let flags = r.u32(2)
  let reversed = 0
  for (let i = 0; i < 32; i++) {
    reversed = (reversed << 1) | (flags & 1)
    flags >>>= 1
  }
  const constraints = [...hvcC.subarray(6, 12)]
  while (constraints.length > 0 && constraints[constraints.length - 1] === 0) constraints.pop()
  const tail = constraints.map((byte) => byte.toString(16).toUpperCase()).join(".")
  return `${fourcc}.${space}${profile}.${(reversed >>> 0).toString(16).toUpperCase()}.${tier}${hvcC[12]}${tail ? `.${tail}` : ""}`
}

function codecFromVpcC(vpcC: Uint8Array): string {
  if (vpcC.length < 7) throw new MediaFormatError("vpcC too short")
  // Full box: version and flags first, then profile, level, bit depth in the high nibble.
  return `vp09.${dec2(vpcC[4]!)}.${dec2(vpcC[5]!)}.${dec2(vpcC[6]! >> 4)}`
}

function codecFromAv1C(av1C: Uint8Array): string {
  if (av1C.length < 4) throw new MediaFormatError("av1C too short")
  const profile = av1C[1]! >> 5
  const level = av1C[1]! & 0x1f
  const tier = av1C[2]! & 0x80 ? "H" : "M"
  const depth = av1C[2]! & 0x20 ? 12 : av1C[2]! & 0x40 ? 10 : 8
  return `av01.${profile}.${dec2(level)}${tier}.${dec2(depth)}`
}

/** "mp4a.40.2" and kin, from an esds full box payload (MPEG-4 descriptors). */
function codecFromEsds(r: Reader, esds: BoxRef): string | null {
  let at = esds.start + 4
  const descriptor = (): { tag: number; start: number; end: number } => {
    const tag = r.u8(at++)
    let size = 0
    for (let i = 0; i < 4; i++) {
      const byte = r.u8(at++)
      size = (size << 7) | (byte & 0x7f)
      if (!(byte & 0x80)) break
    }
    return { tag, start: at, end: at + size }
  }
  const es = descriptor()
  if (es.tag !== 3) return null
  const flags = r.u8(at + 2)
  at += 3
  if (flags & 0x80) at += 2
  if (flags & 0x40) at += 1 + r.u8(at)
  if (flags & 0x20) at += 2
  const config = descriptor()
  if (config.tag !== 4) return null
  const objectType = r.u8(at)
  if (objectType === 0x69 || objectType === 0x6b) return "mp3"
  if (objectType !== 0x40) return `mp4a.${hex2(objectType)}`
  at += 13
  if (at >= config.end) return "mp4a.40.2"
  const specific = descriptor()
  if (specific.tag !== 5) return "mp4a.40.2"
  let audioObjectType = r.u8(at) >> 3
  if (audioObjectType === 31) audioObjectType = 32 + (((r.u8(at) & 7) << 3) | (r.u8(at + 1) >> 5))
  return `mp4a.40.${audioObjectType}`
}

/* Tracks ---------------------------------------------------------------- */

const VISUAL = new Set(["avc1", "avc3", "hvc1", "hev1", "vp09", "av01", "mp4v"])

function rotationOf(r: Reader, matrixAt: number): 0 | 90 | 180 | 270 {
  const a = r.i32(matrixAt)
  const b = r.i32(matrixAt + 4)
  const c = r.i32(matrixAt + 12)
  const d = r.i32(matrixAt + 16)
  if (a === 0 && b > 0 && c < 0) return 90
  if (a < 0 && d < 0) return 180
  if (a === 0 && b < 0 && c > 0) return 270
  return 0
}

/** Whether a track says it is video or audio, read from its handler alone. */
function imagemOuSom(r: Reader, trak: BoxRef): boolean {
  const mdia = r.child(trak, "mdia")
  const hdlr = mdia && r.child(mdia, "hdlr")
  if (!hdlr) return false
  const handler = r.type(hdlr.start + 8)
  return handler === "vide" || handler === "soun"
}

function readTrack(r: Reader, trak: BoxRef): Track | null {
  const tkhd = r.child(trak, "tkhd")
  const mdia = r.child(trak, "mdia")
  const mdhd = mdia && r.child(mdia, "mdhd")
  const hdlr = mdia && r.child(mdia, "hdlr")
  const stbl = mdia && r.path(mdia, "minf", "stbl")
  if (!tkhd || !mdhd || !hdlr || !stbl) throw new MediaFormatError("mp4 track without its tables")

  const tkhdV1 = r.u8(tkhd.start) === 1
  const id = r.u32(tkhd.start + (tkhdV1 ? 20 : 12))
  const rotation = rotationOf(r, tkhd.start + (tkhdV1 ? 52 : 40))

  const mdhdV1 = r.u8(mdhd.start) === 1
  const timescale = r.u32(mdhd.start + (mdhdV1 ? 20 : 12))
  const mediaDuration = mdhdV1 ? r.u64(mdhd.start + 24) : r.u32(mdhd.start + 16)
  if (timescale === 0) throw new MediaFormatError("mp4 track with no timescale")

  const handler = r.type(hdlr.start + 8)
  const kind = handler === "vide" ? "video" : handler === "soun" ? "audio" : "other"

  let editMediaTime = 0
  const elst = r.path(trak, "edts", "elst")
  if (elst) {
    const v1 = r.u8(elst.start) === 1
    const count = r.u32(elst.start + 4)
    const size = v1 ? 20 : 12
    for (let i = 0; i < count; i++) {
      const at = elst.start + 8 + i * size
      const mediaTime = v1 ? r.i64(at + 8) : r.i32(at + 4)
      if (mediaTime >= 0) {
        editMediaTime = mediaTime
        break
      }
    }
  }

  const stsd = r.child(stbl, "stsd")
  if (!stsd) throw new MediaFormatError("mp4 track without stsd")
  if (r.u32(stsd.start + 4) !== 1 && kind !== "other") throw new MediaFormatError("mp4 track with several sample descriptions")
  const [entry] = r.children(stsd.start + 8, stsd.end)
  if (!entry) throw new MediaFormatError("mp4 track without a sample entry")

  const track: Track = {
    id,
    kind,
    fourcc: entry.type,
    codec: null,
    entryChildren: [],
    timescale,
    duration: mediaDuration / timescale,
    width: 0,
    height: 0,
    rotation,
    channels: 0,
    sampleRate: 0,
    editMediaTime,
    samples: [],
  }

  if (kind === "video" && VISUAL.has(entry.type)) {
    track.width = r.u16(entry.start + 24)
    track.height = r.u16(entry.start + 26)
    const children = r.children(entry.start + 78, entry.end)
    track.entryChildren = children.map((child) => r.whole(child))
    for (const child of children) {
      const payload = r.bytes.slice(child.start, child.end)
      if (child.type === "avcC") {
        track.codec = codecFromAvcC(entry.type, payload)
        track.description = payload
      } else if (child.type === "hvcC") {
        track.codec = codecFromHvcC(entry.type, payload)
        track.description = payload
      } else if (child.type === "vpcC") {
        track.codec = codecFromVpcC(payload)
      } else if (child.type === "av1C") {
        track.codec = codecFromAv1C(payload)
        track.description = payload
      }
    }
  } else if (kind === "audio") {
    const version = r.u16(entry.start + 8)
    track.channels = r.u16(entry.start + 16)
    track.sampleRate = r.u16(entry.start + 24)
    if (version === 2) {
      track.sampleRate = Math.round(r.view.getFloat64(entry.start + 32))
      track.channels = r.u32(entry.start + 40)
    }
    const childrenStart = entry.start + (version === 1 ? 44 : version === 2 ? 64 : 28)
    // QuickTime may nest the configuration inside a `wave` box.
    const search = (start: number, end: number): BoxRef | undefined => {
      for (const child of r.children(start, end)) {
        if (child.type === "esds" || child.type === "dOps") return child
        if (child.type === "wave") {
          const inner = search(child.start, child.end)
          if (inner) return inner
        }
      }
      return undefined
    }
    const config = search(childrenStart, entry.end)
    if (config) {
      track.entryChildren = [r.whole(config)]
      track.codec = config.type === "dOps" ? "opus" : codecFromEsds(r, config)
    }
  }

  track.samples = readSamples(r, stbl, track.kind === "video")
  return track
}

function readSamples(r: Reader, stbl: BoxRef, video: boolean): Sample[] {
  const table = (type: string): BoxRef | undefined => r.child(stbl, type)

  // Sizes.
  const sizes: number[] = []
  const stsz = table("stsz")
  const stz2 = table("stz2")
  if (stsz) {
    const fixed = r.u32(stsz.start + 4)
    const count = r.u32(stsz.start + 8)
    for (let i = 0; i < count; i++) sizes.push(fixed || r.u32(stsz.start + 12 + i * 4))
  } else if (stz2) {
    const field = r.u8(stz2.start + 7)
    const count = r.u32(stz2.start + 8)
    for (let i = 0; i < count; i++) {
      if (field === 16) sizes.push(r.u16(stz2.start + 12 + i * 2))
      else if (field === 8) sizes.push(r.u8(stz2.start + 12 + i))
      else sizes.push((r.u8(stz2.start + 12 + (i >> 1)) >> (i % 2 ? 0 : 4)) & 0xf)
    }
  } else {
    throw new MediaFormatError("mp4 track without sample sizes")
  }
  const count = sizes.length
  if (count === 0) return []

  // Chunk offsets.
  const offsets: number[] = []
  const stco = table("stco")
  const co64 = table("co64")
  if (stco) {
    const n = r.u32(stco.start + 4)
    for (let i = 0; i < n; i++) offsets.push(r.u32(stco.start + 8 + i * 4))
  } else if (co64) {
    const n = r.u32(co64.start + 4)
    for (let i = 0; i < n; i++) offsets.push(r.u64(co64.start + 8 + i * 8))
  } else {
    throw new MediaFormatError("mp4 track without chunk offsets")
  }

  // Samples per chunk, run-length encoded by first chunk.
  const stsc = table("stsc")
  if (!stsc) throw new MediaFormatError("mp4 track without stsc")
  const runs: { first: number; perChunk: number }[] = []
  const stscCount = r.u32(stsc.start + 4)
  for (let i = 0; i < stscCount; i++) runs.push({ first: r.u32(stsc.start + 8 + i * 12), perChunk: r.u32(stsc.start + 12 + i * 12) })

  // Durations.
  const stts = table("stts")
  if (!stts) throw new MediaFormatError("mp4 track without stts")
  const deltas: number[] = []
  const sttsCount = r.u32(stts.start + 4)
  for (let i = 0; i < sttsCount && deltas.length < count; i++) {
    const n = r.u32(stts.start + 8 + i * 8)
    const delta = r.u32(stts.start + 12 + i * 8)
    for (let k = 0; k < n && deltas.length < count; k++) deltas.push(delta)
  }

  // Composition offsets: version 1 is signed; so is version 0 in practice, when written by QuickTime.
  const offsetsCts: number[] = []
  const ctts = table("ctts")
  if (ctts) {
    const n = r.u32(ctts.start + 4)
    for (let i = 0; i < n && offsetsCts.length < count; i++) {
      const runLength = r.u32(ctts.start + 8 + i * 8)
      const offset = r.i32(ctts.start + 12 + i * 8)
      for (let k = 0; k < runLength && offsetsCts.length < count; k++) offsetsCts.push(offset)
    }
  }

  // Keyframes: no stss means every sample is one.
  let keys: Set<number> | null = null
  const stss = table("stss")
  if (stss && video) {
    keys = new Set()
    const n = r.u32(stss.start + 4)
    for (let i = 0; i < n; i++) keys.add(r.u32(stss.start + 8 + i * 4) - 1)
  }

  const samples: Sample[] = []
  let dts = 0
  let index = 0
  for (let chunk = 0; chunk < offsets.length && index < count; chunk++) {
    let run = runs[0]
    for (const candidate of runs) if (candidate.first <= chunk + 1) run = candidate
    if (!run) throw new MediaFormatError("mp4 stsc is empty")
    let offset = offsets[chunk]!
    for (let k = 0; k < run.perChunk && index < count; k++) {
      const size = sizes[index]!
      const duration = deltas[index] ?? deltas[deltas.length - 1] ?? 0
      samples.push({ offset, size, dts, cts: dts + (offsetsCts[index] ?? 0), duration, keyframe: keys ? keys.has(index) : true })
      offset += size
      dts += duration
      index++
    }
  }
  if (samples.length !== count) throw new MediaFormatError("mp4 sample tables do not agree")
  return samples
}

/**
 * Read the movie: find `moov` among the top-level boxes, parse it.
 * Throws `MediaFormatError` for anything this module does not read.
 */
export async function readMovie(source: ByteSource): Promise<Movie> {
  let at = 0
  let moov: Uint8Array | null = null
  let fragmented = false
  let first = true
  while (at + 8 <= source.size) {
    const head = new Reader(await source.read(at, Math.min(16, source.size - at)))
    let size = head.u32(0)
    const type = head.type(4)
    let header = 8
    if (size === 1) {
      size = head.u64(8)
      header = 16
    } else if (size === 0) {
      size = source.size - at
    }
    if (first && type !== "ftyp" && type !== "wide" && type !== "free" && type !== "mdat" && type !== "moov" && type !== "skip") {
      throw new MediaFormatError("not an mp4 file")
    }
    first = false
    if (size < header || at + size > source.size) {
      // A truncated last box (often a cut mdat): what was read so far may still be enough.
      if (moov) break
      throw new MediaFormatError("mp4 box runs past the file")
    }
    if (type === "moov") moov = (await source.read(at + header, size - header)).slice()
    if (type === "moof") fragmented = true
    at += size
  }
  if (!moov) throw new MediaFormatError("mp4 without moov")
  if (fragmented) throw new MediaFormatError("fragmented mp4 is not supported")

  const r = new Reader(moov)
  const root: BoxRef = { type: "moov", at: 0, start: 0, end: moov.length }
  const mvhd = r.child(root, "mvhd")
  if (!mvhd) throw new MediaFormatError("mp4 without mvhd")
  const v1 = r.u8(mvhd.start) === 1
  const timescale = r.u32(mvhd.start + (v1 ? 20 : 12))
  const duration = v1 ? r.u64(mvhd.start + 24) : r.u32(mvhd.start + 16)
  const tracks = r
    .children(0, moov.length)
    .filter((ref) => ref.type === "trak")
    .map((ref) => {
      try {
        return readTrack(r, ref)
      } catch (error) {
        // A track that is neither picture nor sound (a timecode, a camera's metadata
        // track) is never sent: one this reader cannot parse is skipped, not fatal.
        // Seen on an iPhone MOV cut with ffmpeg: an `mebx` track with no sample entry.
        if (error instanceof MediaFormatError && !imagemOuSom(r, ref)) return null
        throw error
      }
    })
    .filter((track): track is Track => track !== null)
  return { duration: timescale > 0 ? duration / timescale : 0, tracks }
}
