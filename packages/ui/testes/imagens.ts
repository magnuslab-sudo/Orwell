/**
 * Image bytes for tests: the requested size exactly, the structure of the
 * type (signature, blocks, end), and no metadata, so they pass the lossless
 * metadata stripper (`lib/compressao/metadados.ts`) unchanged. Since
 * 8/12/2026 an image that passes without re-encoding goes through it, and it
 * refuses bytes that are not the type they claim: a signature followed by
 * zeros is no image.
 *
 * GIF: at least 26 bytes. PNG: 45 bytes, or 57 and more. JPEG: at least 14.
 */
export function imagemValida(bytes: number, tipo: "image/gif" | "image/png" | "image/jpeg"): Uint8Array {
  const dados = new Uint8Array(bytes)
  if (tipo === "image/gif") {
    // Header, screen descriptor, one 1x1 frame whose data sub-blocks fill the size, trailer.
    dados.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0])
    dados.set([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2], 13)
    let at = 24
    let resto = bytes - at - 2
    while (resto > 0) {
      let tamanho = Math.min(255, resto - 1)
      if (resto - (tamanho + 1) === 1) tamanho--
      dados[at] = tamanho
      at += tamanho + 1
      resto -= tamanho + 1
    }
    dados.set([0, 0x3b], bytes - 2)
  } else if (tipo === "image/png") {
    // Signature, IHDR (1x1 RGBA), one IDAT holding the rest when there is room, IEND.
    dados.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6])
    if (bytes > 45) {
      const idat = bytes - 45 - 12
      dados.set([idat >>> 24, (idat >>> 16) & 0xff, (idat >>> 8) & 0xff, idat & 0xff, 0x49, 0x44, 0x41, 0x54], 33)
    }
    dados.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44], bytes - 12)
  } else {
    // SOI, a start of scan, entropy data (zeros), EOI.
    dados.set([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0])
    dados.set([0xff, 0xd9], bytes - 2)
  }
  return dados
}
