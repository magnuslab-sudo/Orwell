import { describe, expect, it } from "vitest"
import { gifFrameCount, jpegOrientation, sniffImageType, stripMetadata } from "./metadados.js"

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0))
const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff]
const u32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const le32 = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]

/** True when `needle` occurs anywhere in `bytes`. */
function contains(bytes: Uint8Array, needle: string | number[]): boolean {
  const n = typeof needle === "string" ? ascii(needle) : needle
  outer: for (let i = 0; i + n.length <= bytes.length; i++) {
    for (let j = 0; j < n.length; j++) if (bytes[i + j] !== n[j]) continue outer
    return true
  }
  return false
}

/** A JPEG segment: marker, 16-bit length including itself, payload. */
const segment = (marker: number, payload: number[]): number[] => [0xff, marker, ...u16(payload.length + 2), ...payload]

/**
 * A big-endian Exif block with Orientation and a GPS IFD that carries a
 * recognisable ASCII value, the way a phone camera writes it.
 */
function exifWithGps(orientation: number): number[] {
  const secret = ascii("SECRET-GPS-38.7N\0")
  // TIFF header (8) + IFD0: count(2) + 2 entries(24) + next(4) = 38 → GPS IFD at 38.
  const gpsIfd = 38
  const gpsValue = gpsIfd + 2 + 12 + 4
  const tiff = [
    ...ascii("MM"), ...u16(42), ...u32(8),
    ...u16(2),
    ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0,
    ...u16(0x8825), ...u16(4), ...u32(1), ...u32(gpsIfd),
    ...u32(0),
    ...u16(1),
    ...u16(0x001b), ...u16(7), ...u32(secret.length), ...u32(gpsValue),
    ...u32(0),
    ...secret,
  ]
  return [...ascii("Exif\0\0"), ...tiff]
}

function jpeg(orientation = 1): Uint8Array {
  return Uint8Array.from([
    0xff, 0xd8,
    ...segment(0xe0, [...ascii("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...segment(0xe1, exifWithGps(orientation)),
    ...segment(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>SECRET-XMP</x:xmpmeta>")),
    ...segment(0xed, ascii("Photoshop 3.0\0SECRET-IPTC")),
    ...segment(0xfe, ascii("SECRET-COMMENT")),
    ...segment(0xe2, ascii("ICC_PROFILE\0\x01\x01profile-bytes")),
    ...segment(0xdb, [0, ...new Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, 0, 8, 0, 8, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
    ...segment(0xc4, [0, ...new Array<number>(16).fill(0), 0]),
    ...segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]),
    // Entropy-coded data with a stuffed 0xFF and a restart marker inside.
    0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56,
    0xff, 0xd9,
    // What some phones append after the end: a second picture with its own Exif.
    0xff, 0xd8, ...segment(0xe1, [...ascii("Exif\0\0"), ...ascii("SECRET-TRAILER")]), 0xff, 0xd9,
  ])
}

/** Walk the JPEG markers up to SOS: a valid header walks cleanly. */
function markers(bytes: Uint8Array): number[] {
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8])
  const seen: number[] = []
  let i = 2
  while (i < bytes.length) {
    expect(bytes[i]).toBe(0xff)
    const marker = bytes[i + 1]!
    seen.push(marker)
    if (marker === 0xda) break
    i += 2 + ((bytes[i + 2]! << 8) | bytes[i + 3]!)
  }
  return seen
}

describe("stripMetadata: JPEG", () => {
  it("removes Exif with GPS, XMP, IPTC, comments and the trailing picture, and the header still walks", () => {
    const input = jpeg()
    expect(contains(input, "SECRET-GPS")).toBe(true)
    const out = stripMetadata(input, "image/jpeg")
    expect(out).not.toBeNull()
    const bytes = out!
    expect(contains(bytes, "SECRET")).toBe(false)
    expect(contains(bytes, "Exif")).toBe(false)
    expect(contains(bytes, [0x88, 0x25])).toBe(false)
    expect(markers(bytes)).toEqual([0xe0, 0xe2, 0xdb, 0xc0, 0xc4, 0xda])
    expect([bytes[bytes.length - 2], bytes[bytes.length - 1]]).toEqual([0xff, 0xd9])
    // The entropy data passes byte for byte.
    expect(contains(bytes, [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xd9])).toBe(true)
    expect(sniffImageType(bytes)).toBe("image/jpeg")
  })

  it("keeps the orientation in a minimal Exif block, and nothing else from it", () => {
    const out = stripMetadata(jpeg(6), "image/jpeg")!
    expect(jpegOrientation(out)).toBe(6)
    expect(contains(out, "SECRET")).toBe(false)
    expect(contains(out, [0x88, 0x25])).toBe(false)
    expect(markers(out)).toEqual([0xe0, 0xe1, 0xe2, 0xdb, 0xc0, 0xc4, 0xda])
  })

  it("reads the orientation of the source", () => {
    expect(jpegOrientation(jpeg(8))).toBe(8)
    expect(jpegOrientation(jpeg(1))).toBe(1)
  })
})

function pngChunk(type: string, data: number[]): number[] {
  return [...u32(data.length), ...ascii(type), ...data, 0, 0, 0, 0]
}

describe("stripMetadata: PNG", () => {
  it("drops text, Exif and time chunks and keeps the image chunks", () => {
    const input = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...pngChunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
      ...pngChunk("tEXt", ascii("Comment\0SECRET-T")),
      ...pngChunk("eXIf", ascii("MM\0*SECRET-E")),
      ...pngChunk("tIME", [7, 234, 12, 8, 10, 0, 0]),
      ...pngChunk("iCCP", ascii("icc\0\0data")),
      ...pngChunk("IDAT", [1, 2, 3, 4]),
      ...pngChunk("zTXt", ascii("k\0\0SECRET-Z")),
      ...pngChunk("iTXt", ascii("XML:com.adobe.xmp\0\0\0\0\0SECRET-I")),
      ...pngChunk("IEND", []),
    ])
    const out = stripMetadata(input, "image/png")!
    expect(contains(out, "SECRET")).toBe(false)
    expect(contains(out, "tIME")).toBe(false)
    for (const kept of ["IHDR", "iCCP", "IDAT", "IEND"]) expect(contains(out, kept)).toBe(true)
    expect(sniffImageType(out)).toBe("image/png")
  })
})

function riffChunk(type: string, data: number[]): number[] {
  return [...ascii(type), ...le32(data.length), ...data, ...(data.length % 2 ? [0] : [])]
}

describe("stripMetadata: WebP", () => {
  it("drops EXIF and XMP chunks, clears their flags and fixes the RIFF size", () => {
    const chunks = [
      ...riffChunk("VP8X", [0x10 | 0x08 | 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ...riffChunk("VP8L", [0x2f, 0, 0, 0, 0x10]),
      ...riffChunk("EXIF", ascii("MM\0*SECRET-EXIF")),
      ...riffChunk("XMP ", ascii("<x>SECRET-XMP</x>")),
    ]
    const input = Uint8Array.from([...ascii("RIFF"), ...le32(4 + chunks.length), ...ascii("WEBP"), ...chunks])
    const out = stripMetadata(input, "image/webp")!
    expect(contains(out, "SECRET")).toBe(false)
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
    expect(view.getUint32(4, true)).toBe(out.length - 8)
    // VP8X flags: alpha stays, EXIF and XMP go.
    expect(out[20]).toBe(0x10)
    // The odd-sized VP8L chunk keeps its padding byte.
    expect(out.length).toBe(12 + 18 + 14)
    expect(sniffImageType(out)).toBe("image/webp")
  })
})

function gif(): Uint8Array {
  const frame = [
    0x21, 0xf9, 4, 0, 10, 0, 0, 0,
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0,
    2, 2, 0x4c, 0x01, 0,
  ]
  return Uint8Array.from([
    ...ascii("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0,
    0, 0, 0, 255, 255, 255,
    0x21, 0xff, 11, ...ascii("NETSCAPE2.0"), 3, 1, 0, 0, 0,
    0x21, 0xfe, 13, ...ascii("SECRET-COMMNT"), 0,
    0x21, 0xff, 11, ...ascii("XMP DataXMP"), 10, ...ascii("SECRET-XMP"), 0,
    ...frame,
    ...frame,
    0x3b,
  ])
}

describe("stripMetadata: GIF", () => {
  it("drops comments and XMP and keeps the loop and every frame", () => {
    const out = stripMetadata(gif(), "image/gif")!
    expect(contains(out, "SECRET")).toBe(false)
    expect(contains(out, "NETSCAPE2.0")).toBe(true)
    expect(gifFrameCount(out)).toBe(2)
    expect(out[out.length - 1]).toBe(0x3b)
    expect(sniffImageType(out)).toBe("image/gif")
  })

  it("counts frames", () => {
    expect(gifFrameCount(gif())).toBe(2)
  })
})

describe("stripMetadata: anything else", () => {
  it("returns null for a type it does not know, so the caller re-encodes", () => {
    expect(stripMetadata(Uint8Array.from([1, 2, 3]), "image/bmp")).toBeNull()
  })

  it("returns null for bytes that do not match the type", () => {
    expect(stripMetadata(Uint8Array.from([1, 2, 3, 4, 5]), "image/jpeg")).toBeNull()
  })
})
