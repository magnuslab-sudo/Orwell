/**
 * Times that come from the server or from a sibling, bound before they are kept
 * (CB-2, CB-13).
 *
 * The server stamps each event with its minute (`receivedAtMinute`), and the
 * wire schema bounds it only below. A broken or hostile server can send a
 * minute whose time is past the last date an engine can draw (8.64e15 ms):
 * `toISOString` and `Intl` then throw while the screen draws it, and the seat
 * time is written once and kept. A sibling's vault can hold the same. Here a
 * time is never after one day past this device's clock, and never not finite.
 */
export const DIA_MS = 86_400_000

/** A time this device can keep: finite, not negative, not after one day from `agora`. */
export function tempoLimitado(em: unknown, agora: number = Date.now()): number {
  if (typeof em !== "number" || !Number.isFinite(em) || em < 0) return agora
  return Math.min(em, agora + DIA_MS)
}

/** The time of a server minute, bound. Without a minute, `agora`. */
export function tempoDoMinuto(minuto: number | undefined, agora: number = Date.now()): number {
  return minuto === undefined ? agora : tempoLimitado(minuto * 60_000, agora)
}

/** A stored seat (`{ seq, em }`), with its time bound; `null` when it has no `seq`. */
export function lugarLimitado(lugar: unknown, agora: number = Date.now()): { seq: number; em: number } | null {
  if (typeof lugar !== "object" || lugar === null) return null
  const { seq, em } = lugar as { seq?: unknown; em?: unknown }
  if (typeof seq !== "number" || !Number.isSafeInteger(seq)) return null
  return { seq, em: tempoLimitado(em, agora) }
}
