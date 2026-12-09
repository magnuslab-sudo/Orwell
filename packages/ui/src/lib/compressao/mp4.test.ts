import { describe, expect, it } from "vitest"
import { bytesSource, codecFromAvcC, codecFromHvcC, readMovie } from "./mp4Reader.js"
import { audioSampleEntry, avcSampleEntry, box, fullBox, muxMp4, type MuxTrack } from "./mp4Writer.js"
import { remux } from "./transcode.js"

const ascii = (text: string): Uint8Array => Uint8Array.from([...text].map((c) => c.charCodeAt(0)))
const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff]
const u32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function indexOf(bytes: Uint8Array, text: string): number {
  const n = ascii(text)
  outer: for (let i = 0; i + n.length <= bytes.length; i++) {
    for (let j = 0; j < n.length; j++) if (bytes[i + j] !== n[j]) continue outer
    return i
  }
  return -1
}

/** An avcC for High profile, level 3.1, with one tiny SPS and PPS. */
const AVCC = Uint8Array.from([1, 0x64, 0x00, 0x1f, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0x00, 0x1f, 1, 0, 2, 0x68, 0xee])
/** An esds for AAC-LC, 44.1 kHz stereo. */
const ESDS = fullBox("esds", 0, 0, Uint8Array.from([3, 25, 0, 1, 0, 4, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 2, 0x12, 0x10, 6, 1, 2]))

/** A sample whose bytes say which sample it is, so offsets can be checked. */
const payload = (track: number, index: number, size: number): Uint8Array =>
  Uint8Array.from({ length: size }, (_, i) => (i === 0 ? track : i === 1 ? index : (index * 7 + i) & 0xff))

function sampleMovie(): MuxTrack[] {
  return [
    {
      kind: "video",
      timescale: 90000,
      width: 320,
      height: 240,
      rotation: 90,
      sampleEntry: avcSampleEntry(320, 240, AVCC),
      samples: Array.from({ length: 50 }, (_, i) => ({
        data: payload(1, i, 100 + i),
        duration: 3000,
        ctsOffset: i % 3 === 1 ? 6000 : 0,
        keyframe: i % 25 === 0,
      })),
    },
    {
      kind: "audio",
      timescale: 44100,
      editMediaTime: 2112,
      sampleEntry: audioSampleEntry("mp4a", 2, 44100, ESDS),
      samples: Array.from({ length: 70 }, (_, i) => ({ data: payload(2, i, 20 + (i % 5)), duration: 1024, keyframe: true })),
    },
  ]
}

describe("mp4 muxer and demuxer, round trip", () => {
  it("writes moov before mdat and reads back every sample at its offset", async () => {
    const tracks = sampleMovie()
    const file = concat(muxMp4(tracks))
    expect(indexOf(file, "ftyp")).toBe(4)
    expect(indexOf(file, "moov")).toBeLessThan(indexOf(file, "mdat"))

    const movie = await readMovie(bytesSource(file))
    expect(movie.tracks).toHaveLength(2)
    const [video, audio] = movie.tracks
    expect(video).toMatchObject({ kind: "video", fourcc: "avc1", codec: "avc1.64001f", width: 320, height: 240, rotation: 90, timescale: 90000 })
    expect(video!.description).toEqual(AVCC)
    expect(audio).toMatchObject({ kind: "audio", fourcc: "mp4a", codec: "mp4a.40.2", channels: 2, sampleRate: 44100, editMediaTime: 2112 })
    expect(movie.duration).toBeCloseTo(50 * 3000 / 90000, 2)

    for (const [t, track] of movie.tracks.entries()) {
      const source = tracks[t]!
      expect(track.samples).toHaveLength(source.samples.length)
      for (const [i, sample] of track.samples.entries()) {
        const want = source.samples[i]!
        expect(sample.size).toBe(want.data.length)
        expect(file.subarray(sample.offset, sample.offset + sample.size)).toEqual(want.data)
        expect(sample.keyframe).toBe(want.keyframe)
        expect(sample.duration).toBe(want.duration)
        expect(sample.cts - sample.dts).toBe(want.ctsOffset ?? 0)
      }
    }
  })

  it("reads co64, ctts version 1, several stsc runs and a missing stss", async () => {
    const data = Uint8Array.from({ length: 30 }, (_, i) => i)
    const entry = avcSampleEntry(16, 16, AVCC)
    const stbl = box(
      "stbl",
      fullBox("stsd", 0, 0, Uint8Array.from(u32(1)), entry),
      fullBox("stts", 0, 0, Uint8Array.from([...u32(1), ...u32(3), ...u32(10)])),
      fullBox("ctts", 1, 0, Uint8Array.from([...u32(3), ...u32(1), ...u32(0), ...u32(1), ...u32(-10 >>> 0), ...u32(1), ...u32(10)])),
      fullBox("stsc", 0, 0, Uint8Array.from([...u32(2), ...u32(1), ...u32(2), ...u32(1), ...u32(2), ...u32(1), ...u32(1)])),
      fullBox("stsz", 0, 0, Uint8Array.from([...u32(0), ...u32(3), ...u32(10), ...u32(5), ...u32(7)])),
      fullBox("co64", 0, 0, Uint8Array.from([...u32(2), ...u32(0), ...u32(0), ...u32(0), ...u32(15)])),
    )
    const moov = box(
      "moov",
      fullBox("mvhd", 0, 0, Uint8Array.from([...u32(0), ...u32(0), ...u32(1000), ...u32(30), ...new Array<number>(80).fill(0)])),
      box(
        "trak",
        fullBox("tkhd", 0, 3, Uint8Array.from([...u32(0), ...u32(0), ...u32(1), ...u32(0), ...u32(30), ...new Array<number>(52).fill(0), ...u32(16 << 16), ...u32(16 << 16)])),
        box(
          "mdia",
          fullBox("mdhd", 0, 0, Uint8Array.from([...u32(0), ...u32(0), ...u32(1000), ...u32(30), ...u16(0), ...u16(0)])),
          fullBox("hdlr", 0, 0, Uint8Array.from([...u32(0), ...ascii("vide"), ...new Array<number>(13).fill(0)])),
          box("minf", stbl),
        ),
      ),
    )
    // The mdat goes first here, so the co64 offsets are absolute from the file start.
    const mdat = box("mdat", data)
    const head = 8
    const file = concat([mdat, moov])
    // Patch the co64 offsets now that the mdat position is known: chunk 1 at 0, chunk 2 at 15.
    const co64 = indexOf(file, "co64")
    new DataView(file.buffer).setUint32(co64 + 4 + 4 + 4 + 4, head)
    new DataView(file.buffer).setUint32(co64 + 4 + 4 + 4 + 8 + 4, head + 15)

    const movie = await readMovie(bytesSource(file))
    const samples = movie.tracks[0]!.samples
    expect(samples.map((s) => [s.offset, s.size])).toEqual([[8, 10], [18, 5], [23, 7]])
    expect(samples.map((s) => s.cts - s.dts)).toEqual([0, -10, 10])
    expect(samples.every((s) => s.keyframe)).toBe(true)
  })
})

describe("codec strings", () => {
  it("reads the H.264 profile and level from avcC", () => {
    expect(codecFromAvcC("avc1", AVCC)).toBe("avc1.64001f")
  })

  it("builds the HEVC string of ISO 14496-15 annex E", () => {
    const hvcC = Uint8Array.from([1, 0x01, 0x60, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 93, 0xf0, 0, 0xfc, 0xfd, 0xf8, 0xf8, 0, 0, 0x0f, 0])
    expect(codecFromHvcC("hvc1", hvcC)).toBe("hvc1.1.6.L93.B0")
  })
})

describe("remux", () => {
  /** A muxed file with a phone-style `udta` (a location) spliced into its moov, offsets fixed. */
  function withLocation(): Uint8Array {
    const file = concat(muxMp4(sampleMovie()))
    const udta = box("udta", box("\u00a9xyz", Uint8Array.from([0, 17, 0x15, 0xc7]), ascii("+38.7223-009.1393/")))
    const moovAt = indexOf(file, "moov") - 4
    const moovSize = new DataView(file.buffer).getUint32(moovAt)
    const out = concat([file.subarray(0, moovAt + moovSize), udta, file.subarray(moovAt + moovSize)])
    const view = new DataView(out.buffer)
    view.setUint32(moovAt, moovSize + udta.length)
    // The mdat moved by the udta size: every chunk offset moves with it.
    for (let at = indexOf(out, "stco"); at > 0 && at < moovAt + moovSize; ) {
      const count = view.getUint32(at + 8)
      for (let i = 0; i < count; i++) view.setUint32(at + 12 + i * 4, view.getUint32(at + 12 + i * 4) + udta.length)
      const next = indexOf(out.subarray(at + 4), "stco")
      at = next < 0 ? -1 : at + 4 + next
    }
    return out
  }

  it("drops udta and meta (location, device model) and keeps every sample byte for byte", async () => {
    const file = withLocation()
    expect(indexOf(file, "+38.7223")).toBeGreaterThan(0)
    const movie = await readMovie(bytesSource(file))
    const clean = concat(await remux(movie, bytesSource(file)))
    expect(indexOf(clean, "+38.7223")).toBe(-1)
    expect(indexOf(clean, "udta")).toBe(-1)
    const back = await readMovie(bytesSource(clean))
    expect(back.tracks.map((t) => t.samples.length)).toEqual([50, 70])
    const first = back.tracks[0]!.samples[7]!
    expect(clean.subarray(first.offset, first.offset + first.size)).toEqual(payload(1, 7, 107))
  })
})
