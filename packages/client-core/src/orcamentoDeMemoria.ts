/**
 * One memory budget for the whole app on this device (A-082, 1.3.41).
 *
 * Each subsystem chose its own cap, and nothing summed them: about 332 MB of
 * caps on any device, before what had none (the audit). A phone tab gets about
 * 1 GB for everything, WebKit, React and decoded images included, and the peaks
 * of different subsystems stack in the same seconds of a start.
 *
 * Two profiles, chosen once by the app at start (`definirPerfilDeMemoria`):
 *   - `computador`: today's numbers, so nothing changes on the desktop;
 *   - `telemovel`: about 300 MB for what the core holds, with smaller caps.
 *
 * A subsystem names itself (`dono`) and asks before it keeps bytes:
 * `reservar(dono, bytes)` says yes only if both its own cap and the total
 * allow it; `libertar` gives them back. Synchronous, so a decision never waits.
 * `uso()` says who holds what: the crash signal carries it, so a memory kill
 * names its holder.
 *
 * One budget per process (a tab, or the desktop's main process): the memory a
 * device has is per process, whatever the number of sessions in it.
 */

export type PerfilDeMemoria = "computador" | "telemovel"

/** The subsystems that keep bytes, by name. */
export type DonoDaMemoria =
  | "videos" // received and played videos held in session memory (`videos.ts` `MemoriaDeVideos`)
  | "montagens" // videos being assembled from parts (`videos.ts`)
  | "retidas" // live frames held behind a channel's catch-up (`session.ts` retained live)
  | "guardadas" // history responses kept for a retry (`historico.ts`)
  | "descomprimido" // one history response inflated (`historico.ts` `descomprimir`)
  | "cache" // the interface's media cache (`packages/ui` `cacheDeMedia.ts`)
  | "grupos" // decoded MLS groups kept resident (the group store's residency)
  | "porGravar" // sealed group records waiting for a vault write

export interface PerfilDoOrcamento {
  /** The sum of every reservation. */
  total: number
  /** Each subsystem's own cap. */
  tectos: Readonly<Record<DonoDaMemoria, number>>
}

const MIB = 1024 * 1024
const VIDEO = 25 * MIB

/** The profiles. The desktop keeps the caps each module had before this budget existed. */
export const PERFIS_DE_MEMORIA: Readonly<Record<PerfilDeMemoria, PerfilDoOrcamento>> = {
  computador: {
    total: Number.POSITIVE_INFINITY,
    tectos: {
      videos: 4 * VIDEO,
      montagens: 2 * VIDEO,
      retidas: 24_000_000,
      guardadas: 16 * MIB,
      descomprimido: 64 * MIB,
      cache: 64 * MIB,
      grupos: Number.POSITIVE_INFINITY,
      porGravar: Number.POSITIVE_INFINITY,
    },
  },
  telemovel: {
    total: 300_000_000,
    tectos: {
      videos: VIDEO,
      montagens: VIDEO,
      retidas: 12_000_000,
      guardadas: 8 * MIB,
      descomprimido: 8 * MIB,
      cache: 32 * MIB,
      grupos: 64_000_000,
      porGravar: 48_000_000,
    },
  },
}

export class OrcamentoDeMemoria {
  readonly perfil: PerfilDeMemoria
  readonly #limites: PerfilDoOrcamento
  readonly #porDono = new Map<DonoDaMemoria, number>()
  #total = 0
  #recusas = 0

  constructor(perfil: PerfilDeMemoria = "computador", limites: PerfilDoOrcamento = PERFIS_DE_MEMORIA[perfil]) {
    this.perfil = perfil
    this.#limites = limites
  }

  /** This subsystem's cap in this profile. */
  tecto(dono: DonoDaMemoria): number {
    return this.#limites.tectos[dono]
  }

  /** Room for `bytes` more, for this subsystem: reserved and true, or nothing reserved and false. */
  reservar(dono: DonoDaMemoria, bytes: number): boolean {
    if (!(bytes >= 0)) return false
    const dele = this.#porDono.get(dono) ?? 0
    if (dele + bytes > this.#limites.tectos[dono] || this.#total + bytes > this.#limites.total) {
      this.#recusas++
      return false
    }
    this.#porDono.set(dono, dele + bytes)
    this.#total += bytes
    return true
  }

  /** Gives bytes back. Never below zero: a double release is a bug, not a credit. */
  libertar(dono: DonoDaMemoria, bytes: number): void {
    const dele = this.#porDono.get(dono) ?? 0
    const sai = Math.min(dele, Math.max(0, bytes))
    this.#porDono.set(dono, dele - sai)
    this.#total -= sai
  }

  uso(): { perfil: PerfilDeMemoria; total: number; recusas: number; porDono: Partial<Record<DonoDaMemoria, number>> } {
    const porDono: Partial<Record<DonoDaMemoria, number>> = {}
    for (const [dono, bytes] of this.#porDono) if (bytes > 0) porDono[dono] = bytes
    return { perfil: this.perfil, total: this.#total, recusas: this.#recusas, porDono }
  }
}

let actual = new OrcamentoDeMemoria("computador")

/** The app says once, at start, what device this is. Web: the phone test `useTelemovel` uses; desktop: `computador`. */
export function definirPerfilDeMemoria(perfil: PerfilDeMemoria): OrcamentoDeMemoria {
  actual = new OrcamentoDeMemoria(perfil)
  return actual
}

/** The budget of this process. */
export function orcamentoDeMemoria(): OrcamentoDeMemoria {
  return actual
}
