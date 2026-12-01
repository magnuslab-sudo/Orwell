/*
  Deep equality of stored and received payloads (D9 split, a stage E1 leftover):
  pure helpers moved from `session.ts` as they were, re-exported by it.
*/

/**
 * Two state payloads say the same thing: equal field by field, key order aside,
 * with `autoria` left out (a signature over the same content, by the same author,
 * may differ in bytes). See `#estadoRepetido`.
 *
 * The stored copy went through the media store: an attachment there holds
 * `{ ref }` where the wire holds the `inline` (A-022). With `mesmaMedia`, an
 * attachment with `ref` on one side and `inline` on the other is the same when
 * `mesmaMedia(inline, ref)` says so (`mesmoTextoQueARef`), and the rest of it is
 * equal. Without it, `ref` against `inline` is a difference.
 */
export function mesmoEstado(guardado: unknown, recebido: unknown, mesmaMedia?: (inline: string, ref: string) => boolean): boolean {
  if (guardado === null || typeof guardado !== "object" || recebido === null || typeof recebido !== "object") return false
  const { autoria: _a, ...semA } = guardado as Record<string, unknown>
  const { autoria: _b, ...semB } = recebido as Record<string, unknown>
  return igualProfundo(semA, semB, mesmaMedia)
}

export function igualProfundo(a: unknown, b: unknown, mesmaMedia?: (inline: string, ref: string) => boolean): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const lista = b as unknown[]
    return a.length === lista.length && a.every((valor, i) => igualProfundo(valor, lista[i], mesmaMedia))
  }
  let x = a as Record<string, unknown>
  let y = b as Record<string, unknown>
  if (mesmaMedia) {
    const porRef = typeof x["ref"] === "string" && typeof y["inline"] === "string" && y["ref"] === undefined && x["inline"] === undefined
    const porInline = typeof y["ref"] === "string" && typeof x["inline"] === "string" && x["ref"] === undefined && y["inline"] === undefined
    if (porRef || porInline) {
      const [comRef, comInline] = porRef ? [x, y] : [y, x]
      if (!mesmaMedia(comInline["inline"] as string, comRef["ref"] as string)) return false
      const { ref: _r, ...semRef } = comRef
      const { inline: _i, ...semInline } = comInline
      x = semRef
      y = semInline
    }
  }
  // An absent key and an `undefined` one are the same: that is how JSON reads both.
  const chaves = new Set([...Object.keys(x), ...Object.keys(y)].filter((k) => x[k] !== undefined || y[k] !== undefined))
  for (const chave of chaves) if (!igualProfundo(x[chave], y[chave], mesmaMedia)) return false
  return true
}
