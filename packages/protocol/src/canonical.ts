/**
 * Canonical JSON, so that two implementations signing "the same" object produce
 * byte-identical input. Without this, a signature check turns into a
 * serializer-compatibility check, and the failures are silent and intermittent.
 *
 * Rules: object keys sorted by UTF-16 code unit, no insignificant whitespace,
 * `undefined` members dropped, no floats (integers only), UTF-8 output.
 */
export function canonicalize(value: unknown): string {
  return serialize(value)
}

export function canonicalBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalize(value))
}

function serialize(value: unknown): string {
  if (value === null) return "null"

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false"
    case "number":
      if (!Number.isInteger(value)) {
        throw new Error("canonical JSON forbids non-integer numbers; use a string or scale to an integer")
      }
      if (!Number.isSafeInteger(value)) {
        throw new Error("canonical JSON forbids integers outside the safe range; use a string")
      }
      return String(value)
    case "string":
      return JSON.stringify(value)
    case "object":
      break
    default:
      throw new Error(`canonical JSON cannot encode ${typeof value}`)
  }

  if (Array.isArray(value)) {
    return `[${value.map(serialize).join(",")}]`
  }

  const record = value as Record<string, unknown>
  const parts: string[] = []
  for (const key of Object.keys(record).sort()) {
    const member = record[key]
    if (member === undefined) continue
    parts.push(`${JSON.stringify(key)}:${serialize(member)}`)
  }
  return `{${parts.join(",")}}`
}

/**
 * base64url without padding. Hand-rolled rather than `Buffer` so the same code
 * runs in the Electron renderer, where we deliberately leave Node integration
 * off.
 */
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
const CODIGOS = Uint8Array.from(B64URL, (letra) => letra.charCodeAt(0))
const VALORES = (() => {
  const valores = new Int16Array(128).fill(-1)
  for (let i = 0; i < B64URL.length; i++) valores[B64URL.charCodeAt(i)] = i
  valores["+".charCodeAt(0)] = 62
  valores["/".charCodeAt(0)] = 63
  return valores
})()
const LETRAS = new TextDecoder()

/*
  Both directions write into one typed array of the exact size (1.3.31). They
  added one character at a time to a string, and pushed each byte into a plain
  array of numbers: on a phone's catch-up that was 450 MB of garbage in 25 s
  (allocation sampling), every vault write and every group export going through
  here, and a phone browser keeps the peak of that memory.
*/
export function toBase64(bytes: Uint8Array): string {
  const inteiros = Math.floor(bytes.length / 3)
  const resto = bytes.length % 3
  const saida = new Uint8Array(inteiros * 4 + (resto === 0 ? 0 : resto + 1))
  let j = 0
  for (let i = 0; i < inteiros * 3; i += 3) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number)
    saida[j++] = CODIGOS[n >>> 18] as number
    saida[j++] = CODIGOS[(n >>> 12) & 63] as number
    saida[j++] = CODIGOS[(n >>> 6) & 63] as number
    saida[j++] = CODIGOS[n & 63] as number
  }
  if (resto > 0) {
    const a = bytes[inteiros * 3] as number
    const b = resto === 2 ? (bytes[inteiros * 3 + 1] as number) : 0
    saida[j++] = CODIGOS[a >>> 2] as number
    saida[j++] = CODIGOS[((a & 3) << 4) | (b >>> 4)] as number
    if (resto === 2) saida[j++] = CODIGOS[(b & 15) << 2] as number
  }
  return LETRAS.decode(saida)
}

/**
 * Decodes base64url, and standard base64 too.
 *
 * The two alphabets differ only in the last two characters (`-_` against `+/`),
 * so accepting both costs one substitution and removes an entire class of
 * interoperability failure: a value produced by some other library's `base64`
 * would otherwise fail to decode for no reason a caller could act on. Encoding
 * always emits base64url. Reading stops at the first `=`.
 */
export function fromBase64(text: string): Uint8Array {
  let fim = text.indexOf("=")
  if (fim < 0) fim = text.length
  const saida = new Uint8Array(Math.floor((fim * 6) / 8))
  let bits = 0
  let valor = 0
  let j = 0
  for (let i = 0; i < fim; i++) {
    const codigo = text.charCodeAt(i)
    const indice = codigo < 128 ? (VALORES[codigo] as number) : -1
    if (indice < 0) throw new Error(`invalid base64 character: ${String.fromCodePoint(text.codePointAt(i) as number)}`)
    valor = ((valor << 6) | indice) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      saida[j++] = (valor >>> bits) & 0xff
    }
  }
  return saida
}

/**
 * The one spelling of these bytes: decoded, then encoded again as base64url with
 * no padding (1.4.7, U15). `fromBase64` reads several texts as the same bytes
 * (the spare bits of the last character, `+/` for `-_`, anything after `=`), so a
 * key compared or stored as text goes through here first. A text that does not
 * decode comes back as it is: it matches no key.
 */
export function canonicalBase64(text: string): string {
  try {
    return toBase64(fromBase64(text))
  } catch {
    return text
  }
}

/**
 * The one spelling of a 32-byte key (an Ed25519 device or account key), for a key
 * compared or stored as text (1.4.7, U15). Any other text (not a key) comes back
 * as it is, so labels and test values that are not keys keep their own identity.
 */
export function canonicalKey(text: string): string {
  try {
    const bytes = fromBase64(text)
    return bytes.length === 32 ? toBase64(bytes) : text
  } catch {
    return text
  }
}
