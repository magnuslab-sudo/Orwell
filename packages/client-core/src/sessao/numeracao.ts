/**
 * The session's running numbers (D9 split, stage E4a, 1.3.42): the `ref` of
 * each backfill page and the order mark of each send, moved from `session.ts`
 * as they were. One per session; never reset.
 */
export class Numeracao {
  /** The `ref` of the next `channel.backfill`. See `#onFrame`. */
  #refsDePagina = 0
  refDePagina(): string {
    this.#refsDePagina += 1
    return `p${this.#refsDePagina}`
  }

  /** The order of the next send. See `Reenviavel.ordem`. */
  #ordemDosEnvios = 0

  proximaOrdem(): number {
    this.#ordemDosEnvios += 1
    return this.#ordemDosEnvios
  }
}
