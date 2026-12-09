/**
 * Lossless metadata stripping, on bytes.
 *
 * A photo carries more than its pixels: the place it was taken (Exif GPS),
 * the phone model and serial, the editing software, the time, a comment, and
 * sometimes a second, hidden picture after the end (a depth map, a preview)
 * with its own Exif. Nobody sharing a photo means to share those. Re-encoding
 * drops them, but a file that already fits passes WITHOUT re-encoding (it
 * would only get worse), so it needs this: the same image data, byte for
 * byte, without the blocks that describe it.
 *
 * What is kept, on purpose:
 * - The colour profile (JPEG APP2 ICC, PNG iCCP, WebP ICCP): it describes how
 *   to show the colours, not who took the photo; a P3 photo without it looks dull.
 * - JPEG orientation: without it a phone photo shows sideways, and the
 *   pixels cannot be rotated without re-encoding. So the Exif block is
 *   rebuilt with that one tag and nothing else. WebP and PNG carry the
 *   orientation in their Exif too, but no engine applies it there, so their
 *   Exif goes whole.
 * - The GIF loop count (NETSCAPE2.0), the frame timings and every frame.
 *
 * Each function returns `null` when the bytes are not what the type says, or
 * are cut short: the caller then re-encodes, which strips everything anyway.
 */

import { concat } from "./bytes.js"

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0))

function startsWith(bytes: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > bytes.length) return false
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false
  return true
}


/** The image type from the first bytes, whatever the file name or the picker said. Empty when unknown. */
export function sniffImageType(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"
  if (startsWith(bytes, 0, "\x89PNG\r\n\x1a\n")) return "image/png"
  if (startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP")) return "image/webp"
  if (startsWith(bytes, 0, "GIF87a") || startsWith(bytes, 0, "GIF89a")) return "image/gif"
  if (startsWith(bytes, 4, "ftypavif") || startsWith(bytes, 4, "ftypavis")) return "image/avif"
  return ""
}

/**
 * The same image without metadata, or `null` when this type or these bytes
 * cannot be stripped losslessly (the caller re-encodes then).
 */
export function stripMetadata(bytes: Uint8Array, mediaType: string): Uint8Array | null {
  switch (mediaType) {
    case "image/jpeg":
      return stripJpeg(bytes)
    case "image/png":
      return stripPng(bytes)
    case "image/webp":
      return stripWebp(bytes)
    case "image/gif":
      return walkGif(bytes)?.out ?? null
    default:
      return null
  }
}

/* JPEG ------------------------------------------------------------------ */

interface JpegSegment {
  marker: number
  /** The whole segment, marker included. */
  bytes: Uint8Array
}

/**
 * The marker segments of a JPEG, entropy data included as pseudo-segments
 * (marker 0), up to and including the first EOI. What follows the first EOI
 * is left out: that is where phones append hidden pictures.
 */
function jpegSegments(bytes: Uint8Array): JpegSegment[] | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  const segments: JpegSegment[] = [{ marker: 0xd8, bytes: bytes.subarray(0, 2) }]
  let i = 2
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) return null
    // Fill bytes: any number of 0xFF may precede a marker.
    while (bytes[i + 1] === 0xff) i++
    if (i + 1 >= bytes.length) return null
    const marker = bytes[i + 1]!
    if (marker === 0xd9) {
      segments.push({ marker, bytes: bytes.subarray(i, i + 2) })
      return segments
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      segments.push({ marker, bytes: bytes.subarray(i, i + 2) })
      i += 2
      continue
    }
    if (i + 4 > bytes.length) return null
    const end = i + 2 + ((bytes[i + 2]! << 8) | bytes[i + 3]!)
    if (end > bytes.length || end < i + 4) return null
    segments.push({ marker, bytes: bytes.subarray(i, end) })
    i = end
    if (marker !== 0xda) continue
    // Entropy-coded data runs to the next marker that is not a stuffed 0xFF00
    // or a restart marker (progressive files have several scans).
    let j = i
    while (j < bytes.length) {
      if (bytes[j] === 0xff) {
        const next = bytes[j + 1]
        if (next === 0x00 || (next !== undefined && next >= 0xd0 && next <= 0xd7)) {
          j += 2
          continue
        }
        if (next === 0xff) {
          j++
          continue
        }
        break
      }
      j++
    }
    segments.push({ marker: 0, bytes: bytes.subarray(i, j) })
    i = j
  }
  return null
}

/** Whether a JPEG segment describes the picture (kept) or the photo's context (dropped). */
function keepJpegSegment(segment: JpegSegment): boolean {
  const { marker, bytes } = segment
  if (marker === 0xe0) return startsWith(bytes, 4, "JFIF\0")
  if (marker === 0xe2) return startsWith(bytes, 4, "ICC_PROFILE\0")
  if (marker === 0xee) return startsWith(bytes, 4, "Adobe")
  // Every other APPn (Exif, XMP, MPF, maker blocks) and COM.
  if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) return false
  return true
}

/** The orientation tag (1 to 8) of a TIFF block, 1 when absent or unreadable. */
function tiffOrientation(tiff: Uint8Array): number {
  if (tiff.length < 8) return 1
  const little = tiff[0] === 0x49
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const ifd = view.getUint32(4, little)
  if (ifd + 2 > tiff.length) return 1
  const count = view.getUint16(ifd, little)
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12
    if (entry + 12 > tiff.length) return 1
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little)
      return value >= 1 && value <= 8 ? value : 1
    }
  }
  return 1
}

/** The Exif orientation of a JPEG (1 to 8). 1 means "as stored", and is the answer when there is none. */
export function jpegOrientation(bytes: Uint8Array): number {
  const segments = jpegSegments(bytes)
  if (!segments) return 1
  for (const segment of segments) {
    if (segment.marker === 0xda) break
    if (segment.marker === 0xe1 && startsWith(segment.bytes, 4, "Exif\0\0")) return tiffOrientation(segment.bytes.subarray(10))
  }
  return 1
}

/** An APP1 Exif segment holding only the orientation tag. */
function minimalExif(orientation: number): Uint8Array {
  const payload = [
    ...ascii("Exif\0\0"),
    ...ascii("MM\0*"), 0, 0, 0, 8,
    0, 1,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,
    0, 0, 0, 0,
  ]
  const length = payload.length + 2
  return Uint8Array.from([0xff, 0xe1, length >> 8, length & 0xff, ...payload])
}

function stripJpeg(bytes: Uint8Array): Uint8Array | null {
  const segments = jpegSegments(bytes)
  if (!segments) return null
  const orientation = jpegOrientation(bytes)
  const kept = segments.filter(keepJpegSegment).map((segment) => segment.bytes)
  if (orientation !== 1) {
    // After SOI and JFIF, before everything else, where readers look for it.
    const at = segments[1]?.marker === 0xe0 && keepJpegSegment(segments[1]) ? 2 : 1
    kept.splice(at, 0, minimalExif(orientation))
  }
  return concat(kept)
}

/* PNG ------------------------------------------------------------------- */

/** Text, Exif and time chunks. Everything else describes the picture. */
const PNG_DROPPED = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"])

function stripPng(bytes: Uint8Array): Uint8Array | null {
  if (sniffImageType(bytes) !== "image/png") return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const kept: Uint8Array[] = [bytes.subarray(0, 8)]
  let i = 8
  while (i + 12 <= bytes.length) {
    const length = view.getUint32(i)
    const end = i + 12 + length
    if (end > bytes.length) return null
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
    // Chunks are copied whole, CRC included: none of them changes.
    if (!PNG_DROPPED.has(type)) kept.push(bytes.subarray(i, end))
    i = end
    if (type === "IEND") return concat(kept)
  }
  return null
}

/* WebP ------------------------------------------------------------------ */

const VP8X_EXIF = 0x08
const VP8X_XMP = 0x04

function stripWebp(bytes: Uint8Array): Uint8Array | null {
  if (sniffImageType(bytes) !== "image/webp") return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const riffEnd = Math.min(bytes.length, 8 + view.getUint32(4, true))
  const kept: Uint8Array[] = []
  let i = 12
  while (i + 8 <= riffEnd) {
    const type = String.fromCharCode(...bytes.subarray(i, i + 4))
    const size = view.getUint32(i + 4, true)
    const end = i + 8 + size + (size % 2)
    if (i + 8 + size > riffEnd) return null
    const chunk = bytes.slice(i, Math.min(end, riffEnd))
    if (type === "VP8X" && chunk.length > 8) chunk[8] = chunk[8]! & ~(VP8X_EXIF | VP8X_XMP)
    if (type !== "EXIF" && type !== "XMP ") kept.push(chunk)
    i = end
  }
  const body = concat(kept)
  const header = new Uint8Array(12)
  header.set(ascii("RIFF"))
  new DataView(header.buffer).setUint32(4, body.length + 4, true)
  header.set(ascii("WEBP"), 8)
  return concat([header, body])
}

/* GIF ------------------------------------------------------------------- */

/** The application extensions that make a GIF animate. Every other one (XMP, ICC, unknown) goes. */
const GIF_KEPT_APPLICATIONS = ["NETSCAPE2.0", "ANIMEXTS1.0"]

/**
 * Walk a GIF's blocks: the stripped bytes and the frame count, or `null`
 * when the blocks do not add up. A GIF that ends without its trailer, which
 * engines draw anyway, gets one.
 */
function walkGif(bytes: Uint8Array): { out: Uint8Array; frames: number } | null {
  if (sniffImageType(bytes) !== "image/gif" || bytes.length < 13) return null
  const colourTable = (packed: number): number => (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0)
  /** The end of a run of sub-blocks starting at `at`, past its zero terminator. */
  const subBlocksEnd = (at: number): number => {
    let i = at
    while (i < bytes.length) {
      const size = bytes[i]!
      i += 1 + size
      if (size === 0) return i
    }
    return -1
  }
  let i = 13 + colourTable(bytes[10]!)
  if (i > bytes.length) return null
  const kept: Uint8Array[] = [bytes.subarray(0, i)]
  let frames = 0
  while (i < bytes.length) {
    const introducer = bytes[i]
    if (introducer === 0x3b) {
      kept.push(bytes.subarray(i, i + 1))
      return { out: concat(kept), frames }
    }
    if (introducer === 0x2c) {
      if (i + 11 > bytes.length) return null
      const data = i + 10 + colourTable(bytes[i + 9]!) + 1
      const end = subBlocksEnd(data)
      if (end < 0) return null
      kept.push(bytes.subarray(i, end))
      frames++
      i = end
      continue
    }
    if (introducer === 0x21) {
      const label = bytes[i + 1]
      const end = subBlocksEnd(i + 2)
      if (end < 0) return null
      const application = label === 0xff && GIF_KEPT_APPLICATIONS.some((name) => bytes[i + 2] === 11 && startsWith(bytes, i + 3, name))
      if (label === 0xf9 || label === 0x01 || application) kept.push(bytes.subarray(i, end))
      i = end
      continue
    }
    return null
  }
  kept.push(Uint8Array.of(0x3b))
  return { out: concat(kept), frames }
}

/** How many frames a GIF has. 0 when the bytes are not a readable GIF. */
export function gifFrameCount(bytes: Uint8Array): number {
  return walkGif(bytes)?.frames ?? 0
}
