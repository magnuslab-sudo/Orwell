/**
 * The paused connection (A-046).
 *
 * iOS fires `pagehide` with `persisted` on every screen lock and app switch, on a
 * page that stays in memory. The web host used to close the socket there and
 * run the whole connection again on return: login, `welcome.resync`, catch-up of
 * every channel, and the history and anti-entropy restarts. Even a 2 s lock paid
 * for all of it, and catch-up pages in flight were dropped.
 *
 * Now a suspend PAUSES the session instead (the tab keeps the account, P-00):
 *  - The socket stays open. What the server sends meanwhile is held here, raw
 *    and in order, without being applied: nothing changes in memory, so nothing
 *    is left to write to a vault that the host has sealed.
 *  - Nothing is sent (`Session.#send` refuses, as with no connection).
 *  - On return, the held frames are applied in order, as if they had just
 *    arrived, and the session runs its usual return check (`Session.retomar`):
 *    under `AUSENCIA_QUE_RELIGA_MS` with frames, nothing; else a `ping` check,
 *    or a new connection after a long silent absence.
 *  - If the server closed the socket meanwhile, or more than `BYTES_MAXIMOS`
 *    arrived, the held frames are dropped and the session connects again. That
 *    is safe: the new connection recovers every channel from the stored cursor
 *    and asks for the Welcomes again, which is what every suspend did before.
 *
 * This module only keeps the frames and the counts. `Session` decides.
 */
export class PausaDaLigacao {
  /**
   * The most a pause holds, in UTF-16 units of the raw frames (about bytes for
   * JSON). Past it, the pause gives up its frames and the return reconnects. A
   * phone with a heavy account can get Welcomes of several MB; holding them
   * costs the same memory as applying them, but a bound keeps a long pause from
   * growing without limit.
   */
  static BYTES_MAXIMOS = 16 * 1024 * 1024

  #ativa = false
  #desde = 0
  #tramas: string[] = []
  #bytes = 0
  #excedeu = false
  #fechou = false

  /** Is the session paused now? */
  get ativa(): boolean {
    return this.#ativa
  }

  /** When the pause started (ms since the epoch), or 0. */
  get desde(): number {
    return this.#ativa ? this.#desde : 0
  }

  /** How many frames are held now. For the tests and the diagnostics. */
  get retidas(): number {
    return this.#tramas.length
  }

  comecar(agora: number = Date.now()): void {
    this.#ativa = true
    this.#desde = agora
    this.#tramas = []
    this.#bytes = 0
    this.#excedeu = false
    this.#fechou = false
  }

  /**
   * A frame arrived. `true` if the pause took it (the caller does not apply it
   * now). Past the limit it keeps nothing more and drops what it had: the return
   * reconnects anyway, and the new connection fetches everything again.
   */
  reter(dados: string): boolean {
    if (!this.#ativa) return false
    if (this.#excedeu) return true
    this.#bytes += dados.length
    if (this.#bytes > PausaDaLigacao.BYTES_MAXIMOS) {
      this.#excedeu = true
      this.#tramas = []
      return true
    }
    this.#tramas.push(dados)
    return true
  }

  /** The socket closed during the pause. The return connects again. */
  marcarFechada(): void {
    if (this.#ativa) this.#fechou = true
  }

  /**
   * Ends the pause. `tramas` are the held frames in arrival order, to apply now.
   * `religar` says the held frames are not complete (closed socket, or past the
   * limit): the caller drops the socket and connects again, and `tramas` is empty.
   */
  acabar(): { tramas: string[]; religar: boolean; pausadaMs: number } {
    const religar = this.#excedeu || this.#fechou
    const tramas = religar ? [] : this.#tramas
    const pausadaMs = this.#ativa ? Math.max(0, Date.now() - this.#desde) : 0
    this.#ativa = false
    this.#desde = 0
    this.#tramas = []
    this.#bytes = 0
    this.#excedeu = false
    this.#fechou = false
    return { tramas, religar, pausadaMs }
  }
}
