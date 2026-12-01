/**
 * The order in which a catch-up recovers channels (12/11/2026, and P-05 in 1.3.42).
 *
 * The channels the person used last go first: "used" is the read mark
 * (`lidas`), which the interface moves when a conversation is on screen. A
 * room's mark lives under `<channel>\u001f<room>` (`porLerPorSala.ts` in the
 * interface), so a channel counts by the newest of its own mark and its rooms'.
 *
 * P-05: the marks are read again at each pick, not once at the start. A channel
 * the person opens during a long catch-up gets a fresh mark, and is the next one
 * recovered, so the message typed there leaves first.
 */

/** The separator of a room's read mark key. The same as the interface's `SEPARADOR_DA_SALA`. */
const SEPARADOR_DA_SALA = "\u001f"

/** When the person last used this channel (its read mark or one of its rooms'), or -1. */
export function usoDoCanal(lidas: Readonly<Record<string, number>>, canal: string): number {
  let uso = lidas[canal] ?? -1
  const prefixo = canal + SEPARADOR_DA_SALA
  for (const [chave, marca] of Object.entries(lidas)) if (marca > uso && chave.startsWith(prefixo)) uso = marca
  return uso
}

/** Takes the next channel out of `fila`: the most recently used now; ties keep the queue order. */
export function tirarDaFila(fila: string[], lidas: Readonly<Record<string, number>>): string | undefined {
  if (fila.length === 0) return undefined
  let melhor = 0
  let usoMelhor = usoDoCanal(lidas, fila[0]!)
  for (let i = 1; i < fila.length; i++) {
    const uso = usoDoCanal(lidas, fila[i]!)
    if (uso > usoMelhor) {
      melhor = i
      usoMelhor = uso
    }
  }
  return fila.splice(melhor, 1)[0]
}
