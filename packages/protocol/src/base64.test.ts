import { describe, expect, it } from "vitest"
import { fromBase64, toBase64 } from "./canonical.js"

/**
 * The typed-array base64 (1.3.31) gives the same text and bytes as before:
 * base64url without padding out, base64url or standard (with or without `=`) in.
 */
const aleatorio = (n: number): Uint8Array => {
  const bytes = new Uint8Array(n)
  for (let i = 0; i < n; i += 65_536) crypto.getRandomValues(bytes.subarray(i, Math.min(n, i + 65_536)))
  return bytes
}

describe("base64", () => {
  it("matches Node's base64url for every length up to 300, and back", () => {
    for (let n = 0; n <= 300; n++) {
      const bytes = aleatorio(n)
      const texto = toBase64(bytes)
      expect(texto).toBe(Buffer.from(bytes).toString("base64url"))
      expect(fromBase64(texto)).toEqual(bytes)
    }
  })

  it("reads standard base64 with padding", () => {
    for (let n = 0; n <= 40; n++) {
      const bytes = aleatorio(n)
      expect(fromBase64(Buffer.from(bytes).toString("base64"))).toEqual(bytes)
    }
  })

  it("refuses a character outside both alphabets", () => {
    expect(() => fromBase64("ab$d")).toThrow("invalid base64 character: $")
    expect(() => fromBase64("ab d")).toThrow("invalid base64 character:  ")
  })

  it("encodes and decodes 8 MB in one pass, quickly", () => {
    const bytes = aleatorio(8 * 1024 * 1024)
    const antes = performance.now()
    const volta = fromBase64(toBase64(bytes))
    const ms = performance.now() - antes
    expect(Buffer.from(volta).equals(Buffer.from(bytes))).toBe(true)
    expect(ms).toBeLessThan(2_000)
  })
})
