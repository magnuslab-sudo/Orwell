import type { EstadoDaSincronia } from "../sincronia/instantaneo.js"
import { entradasDoCanal, type VaultContents } from "../vault.js"

/*
  P-06, the gap note (1.3.42): when a gap is healed, and when the note shows.

  A gap is a `seq` this device received and could not read, in an epoch it had
  (`#anotarLacuna`). The server cannot help with it: the epoch's keys are gone
  (forward secrecy), so asking it again gives the same unreadable frame. What
  can help are the members: anti-entropy compares what each holds and brings
  the items this device lacks, with their `seq`.

  Many gaps were not lost messages at all: the frame could be a typing signal,
  a voice signal, or an anti-entropy report, which are application frames on
  the server too and are never stored. The note said "Some messages here did
  not arrive" for them, for days, and nothing could fetch them.

  So:
   - a gap heals when a stored entry now holds its `seq` (a member or a sibling
     device sent the item);
   - a gap heals when a comparison with a member ended equal AFTER the gap: the
     members hold nothing this device lacks, so the frame was not a message
     anyone kept;
   - the note shows only when no member answered the comparison
     (`sem-resposta`), or in a direct conversation, where there is no
     comparison. While a comparison can still run, the app is still fetching.
*/

/** The time after the gap's server minute that a comparison must come, to cover it. */
const MARGEM_MS = 60_000

/** The `seq`s of this channel's gaps that healed. */
export function lacunasSaradas(
  contents: VaultContents,
  canal: string,
  lacunas: readonly { seq: number; minuto: number }[],
  comparadoEm: number | null,
): number[] {
  if (lacunas.length === 0) return []
  const guardadas = new Set<number>()
  for (const entrada of entradasDoCanal(contents, canal)) if (entrada.seq >= 0) guardadas.add(entrada.seq)
  return lacunas
    .filter((lacuna) => guardadas.has(lacuna.seq) || (comparadoEm !== null && comparadoEm >= lacuna.minuto * 60_000 + MARGEM_MS))
    .map((lacuna) => lacuna.seq)
}

/** The gaps the conversation shows: none while the members can still be asked. */
export function lacunasAMostrar(lacunas: readonly number[], estado: EstadoDaSincronia, semComparacao: boolean): number[] {
  return semComparacao || estado === "sem-resposta" ? [...lacunas] : []
}
