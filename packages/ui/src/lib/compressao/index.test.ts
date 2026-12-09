import { VIDEO_MAX_BYTES } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { compressImage, IMAGE_BUDGETS } from "../images.js"
import { podeTranscodificar, prepararImagem, prepararVideo } from "./index.js"
import { readBlob } from "./bytes.js"
import { avcSampleEntry, box, fullBox, muxMp4 } from "./mp4Writer.js"

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0))
const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff]
const segment = (marker: number, payload: number[]): number[] => [0xff, marker, ...u16(payload.length + 2), ...payload]

/** A small JPEG whose Exif carries a location string, as a phone writes it. */
const JPEG_WITH_GPS = Uint8Array.from([
  0xff, 0xd8,
  ...segment(0xe1, [...ascii("Exif\0\0MM\0*"), 0, 0, 0, 8, 0, 0, ...ascii("SECRET-GPS")]),
  ...segment(0xdb, [0, ...new Array<number>(64).fill(1)]),
  ...segment(0xc0, [8, 0, 8, 0, 8, 1, 1, 0x11, 0]),
  ...segment(0xda, [1, 1, 0, 0, 0x3f, 0]),
  0x12, 0x34,
  0xff, 0xd9,
])

function bytesOfDataUrl(dataUrl: string): string {
  return atob(dataUrl.slice(dataUrl.indexOf(",") + 1))
}

/** jsdom has no image decoder: a fake one that knows the size. */
const decode = async (): Promise<{ width: number; height: number }> => ({ width: 8, height: 8 })

describe("compressImage: every output is metadata-free", () => {
  it("a small JPEG that fits passes without its Exif", async () => {
    const file = new Blob([JPEG_WITH_GPS], { type: "image/jpeg" })
    const out = await compressImage(file, IMAGE_BUDGETS.chat, { decode })
    expect(out.recoded).toBe(false)
    expect(bytesOfDataUrl(out.dataUrl)).not.toContain("SECRET")
    expect(out.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true)
  })

  it("strips even on a device with no decoder", async () => {
    const file = new Blob([JPEG_WITH_GPS], { type: "image/jpeg" })
    const out = await compressImage(file, IMAGE_BUDGETS.chat, {})
    expect(bytesOfDataUrl(out.dataUrl)).not.toContain("SECRET")
  })
})

describe("prepararImagem", () => {
  it("sends the original when asked, without metadata, and says how much it weighed", async () => {
    const file = new Blob([JPEG_WITH_GPS], { type: "image/jpeg" })
    const out = await prepararImagem(file, IMAGE_BUDGETS.chat, { original: true })
    expect(out.recoded).toBe(false)
    expect(bytesOfDataUrl(out.dataUrl)).not.toContain("SECRET")
    expect(out.antes).toBe(file.size)
    expect(out.depois).toBe(out.bytes)
    expect(out.depois).toBeLessThan(out.antes)
  })

  it("refuses an original that does not fit the cap", async () => {
    const big = new Uint8Array(IMAGE_BUDGETS.chat.maxBytes + 100)
    big.set(JPEG_WITH_GPS.subarray(0, JPEG_WITH_GPS.length - 2))
    big.set([0xff, 0xd9], big.length - 2)
    const file = new Blob([big], { type: "image/jpeg" })
    await expect(prepararImagem(file, IMAGE_BUDGETS.chat, { original: true })).rejects.toThrow("the original image is too large to send")
  })
})

/** A tiny MP4 with a location in its udta, to prove the fallback still strips it. */
function mp4WithLocation(): Blob {
  const avcC = Uint8Array.from([1, 0x42, 0xe0, 0x1e, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0xe0, 0x1e, 1, 0, 2, 0x68, 0xce])
  const parts = muxMp4([
    {
      kind: "video",
      timescale: 90000,
      width: 64,
      height: 64,
      rotation: 0,
      sampleEntry: avcSampleEntry(64, 64, avcC),
      samples: Array.from({ length: 30 }, (_, i) => ({ data: new Uint8Array(50).fill(i), duration: 3000, keyframe: i === 0 })),
    },
  ])
  return new Blob([...parts, box("free", Uint8Array.from(ascii("SECRET-LOCATION")))] as BlobPart[], { type: "video/mp4" })
}

describe("prepararVideo without WebCodecs (jsdom, like an old WebKit)", () => {
  it("says it cannot transcode", async () => {
    expect(await podeTranscodificar()).toBe(false)
  })

  it("keeps the original, remuxed without metadata, and says why", async () => {
    const out = await prepararVideo(mp4WithLocation())
    expect(out.recoded).toBe(false)
    expect(out.motivo).toBe("no-webcodecs")
    expect(out.mediaType).toBe("video/mp4")
    expect(out.width).toBe(64)
    expect(out.duration).toBeCloseTo(1, 2)
    const text = new TextDecoder("latin1").decode(await readBlob(out.blob))
    expect(text).not.toContain("SECRET")
    expect(out.bytes).toBe(out.blob.size)
  })

  it("passes a WebM it cannot read as is, within the cap", async () => {
    const webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: "video/webm" })
    const out = await prepararVideo(webm)
    expect(out).toMatchObject({ recoded: false, mediaType: "video/webm", bytes: 7 })
    expect(out.motivo).toBe("no-webcodecs")
  })

  it("refuses an original above the wire cap when it cannot shrink it", async () => {
    const huge = new Blob([new Uint8Array(VIDEO_MAX_BYTES + 1)], { type: "video/mp4" })
    await expect(prepararVideo(huge)).rejects.toThrow("the video is too large")
  })

  it("refuses a type that is not a video", async () => {
    await expect(prepararVideo(new Blob([new Uint8Array(4)], { type: "video/x-matroska" }))).rejects.toThrow("this video format is not accepted")
  })

  it("stops when cancelled", async () => {
    const sinal = AbortSignal.abort()
    await expect(prepararVideo(mp4WithLocation(), { sinal })).rejects.toThrow("the video compression was cancelled")
  })
})

/**
 * The rule (coordinator, 08/12/2026): the app never sends an original video
 * with its metadata. Seen on a real iPhone MOV cut with ffmpeg: a metadata
 * track with no sample entry made the reader give up, and the file went AS IS,
 * location atoms and all.
 */
describe("prepararVideo never sends an original with its metadata", () => {
  /** A QuickTime `udta` location, as a phone writes it: `©xyz` with an ISO 6709 string. */
  const LOCALIZACAO = "+38.7223-009.1393/"
  function udta(): Uint8Array {
    const corpo = [0, LOCALIZACAO.length, 0x15, 0xc7, ...ascii(LOCALIZACAO)]
    // "\u00a9xyz" written byte by byte: the copyright sign is one byte (0xa9) in a box type.
    const xyz = [0, 0, 0, 8 + corpo.length, 0xa9, ...ascii("xyz"), ...corpo]
    return box("udta", Uint8Array.from(xyz))
  }

  /** A track of the metadata kind (`mebx`) whose `stsd` lists no sample entry. */
  function trakSemEntrada(): Uint8Array {
    const zeros = (n: number): Uint8Array => new Uint8Array(n)
    const tkhd = fullBox("tkhd", 0, 3, zeros(8), Uint8Array.of(0, 0, 0, 3), zeros(68))
    const mdhd = fullBox("mdhd", 0, 0, zeros(8), Uint8Array.of(0, 0, 0x5f, 0x90), zeros(4), zeros(4))
    const hdlr = fullBox("hdlr", 0, 0, zeros(4), Uint8Array.from(ascii("meta")), zeros(12), Uint8Array.of(0))
    const stbl = box("stbl", fullBox("stsd", 0, 0, Uint8Array.of(0, 0, 0, 1)), fullBox("stts", 0, 0, zeros(4)), fullBox("stsc", 0, 0, zeros(4)), fullBox("stsz", 0, 0, zeros(8)), fullBox("stco", 0, 0, zeros(4)))
    return box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", stbl)))
  }

  function concatenar(partes: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of partes) {
      out.set(p, at)
      at += p.length
    }
    return out
  }

  /** `mp4WithLocation`'s video, with the damaged metadata track and the location inside `moov`. */
  function movDanificado(): Blob {
    const avcC = Uint8Array.from([1, 0x42, 0xe0, 0x1e, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0xe0, 0x1e, 1, 0, 2, 0x68, 0xce])
    const partes = muxMp4([
      {
        kind: "video",
        timescale: 90000,
        width: 64,
        height: 64,
        rotation: 0,
        sampleEntry: avcSampleEntry(64, 64, avcC),
        samples: Array.from({ length: 30 }, (_, i) => ({ data: new Uint8Array(50).fill(i), duration: 3000, keyframe: i === 0 })),
      },
    ])
    const tudo = concatenar(partes)
    // Find `moov` and grow it at its end; the samples after it move, so each `stco` entry moves too.
    const vista = new DataView(tudo.buffer)
    let i = 0
    while (i < tudo.length && String.fromCharCode(...tudo.subarray(i + 4, i + 8)) !== "moov") i += vista.getUint32(i)
    expect(i).toBeLessThan(tudo.length)
    const antes = vista.getUint32(i)
    const extra = concatenar([trakSemEntrada(), udta()])
    const novo = concatenar([tudo.subarray(0, i + antes), extra, tudo.subarray(i + antes)])
    const nv = new DataView(novo.buffer)
    nv.setUint32(i, antes + extra.length)
    const depoisDoMoov = i + antes
    for (let k = i; k < i + antes - 4; k++) {
      if (String.fromCharCode(...novo.subarray(k, k + 4)) !== "stco") continue
      const n = nv.getUint32(k + 8)
      for (let e = 0; e < n; e++) {
        const pos = k + 12 + e * 4
        const valor = nv.getUint32(pos)
        if (valor >= depoisDoMoov) nv.setUint32(pos, valor + extra.length)
      }
    }
    return new Blob([novo as BlobPart], { type: "video/quicktime" })
  }

  it("the damaged sample really carries the location (the test is not empty)", async () => {
    const texto = new TextDecoder("latin1").decode(await readBlob(movDanificado()))
    expect(texto).toContain(LOCALIZACAO)
  })

  it("skips a metadata track with no sample entry, and sends the video remuxed, without the location", async () => {
    const out = await prepararVideo(movDanificado())
    expect(out.recoded).toBe(false)
    expect(out.mediaType).toBe("video/mp4")
    expect(out.width).toBe(64)
    const texto = new TextDecoder("latin1").decode(await readBlob(out.blob))
    expect(texto).not.toContain(LOCALIZACAO)
    expect(texto).not.toContain("xyz")
  })

  it("a MOV it cannot read at all is refused with the stable error, never sent as is", async () => {
    const lixo = new Blob([Uint8Array.from([0, 0, 0, 16, ...ascii("ftypqt  "), 0, 0, 0, 0, 0, 0, 0, 9, ...ascii("moov"), 1])], { type: "video/quicktime" })
    await expect(prepararVideo(lixo)).rejects.toThrow("this video cannot be sent safely")
  })

  it("a WebM with a Tags or Attachments element is refused; one without goes", async () => {
    const cabeca = [0x1a, 0x45, 0xdf, 0xa3, 0x80]
    const comEtiquetas = new Blob([Uint8Array.from([...cabeca, 0x18, 0x53, 0x80, 0x67, 0x85, 0x12, 0x54, 0xc3, 0x67, 0x80])], { type: "video/webm" })
    await expect(prepararVideo(comEtiquetas)).rejects.toThrow("this video cannot be sent safely")
    const comAnexos = new Blob([Uint8Array.from([...cabeca, 0x19, 0x41, 0xa4, 0x69, 0x80])], { type: "video/webm" })
    await expect(prepararVideo(comAnexos)).rejects.toThrow("this video cannot be sent safely")
    const limpa = new Blob([Uint8Array.from([...cabeca, 1, 2, 3])], { type: "video/webm" })
    expect((await prepararVideo(limpa)).bytes).toBe(8)
  })
})

