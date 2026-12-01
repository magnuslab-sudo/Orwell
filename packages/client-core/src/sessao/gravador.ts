import { addCatchUpCost, catchUpCostSink, costNow } from "../catchUpCost.js"
import { cederAVez, type VaultContents } from "../vault.js"
import type { PortaDoGravador } from "./portas.js"

/**
 * The vault write lane of a session (D9 split, stage E2): the only way state
 * with an anchor relation reaches the disk. It owns the timers and the order
 * (the anchor and the groups in one mutation, the deferred and the batched
 * writes, the failure protocol); the session says what goes into each write
 * through `PortaDoGravador`. Moved from `session.ts` as it was.
 */
export class Gravador {
  readonly #p: PortaDoGravador

  constructor(porta: PortaDoGravador) {
    this.#p = porta
  }

  /**
   * `defer`: the write goes out in the next vault window (`Vault.updateEmBreve`),
   * and the caller doesn't wait for it. It's the live path: an entry in `!984`
   * was ~115 events and ~115 vault writes in full, and that's what froze the app
   * (slow-after-enter, 4/11/2026). Recovery keeps writing page by page and
   * waiting, because it decides where the next one starts.
   */
  async rememberSeq(channel: string, seq: number, adiar = false, janelaMs?: number): Promise<void> {
    const advanced = (this.#p.vault().contents.lastSeq[channel] ?? -1) < seq
    // The anchor did not move and no contributor of the anchor write has anything in memory. See `#contribuintes`.
    if (!advanced && !this.#p.haPorGravar(true)) return
    /*
      The groups to write go in the SAME write as the anchor, and that's the fix.

      The anchor went alone: the vault is rewritten in full, but `contents.groups`
      was only updated by `flush`, which runs a second and a half later. This
      write put on disk the anchor already past the commit next to the group
      BEFORE it. Reloading in that window left the two things mismatched forever:
      recovery starts after the commit, and the group never sees it. One of the
      three epochs in the common room on 12/9/2026 came in through here.

      Serializing the group here costs little next to what was already paid, the
      whole vault is encrypted on each write, and leaves the order guaranteed by
      the write itself: the `seq` event was already applied in memory when this
      runs, so the group going to disk is always at `seq` or after.
    */
    if (advanced) this.#p.esquecerConsumidas(channel, seq)
    const grupos = this.#p.tirarGrupos()
    // History rides in the same write. The vault re-encrypts wholesale on
    // every update, so an extra write per message would double the cost for
    // nothing — the payload just gets a little bigger.
    const escrever = (contents: VaultContents): void => this.#p.escreverAncora(contents, channel, seq, advanced, grupos, adiar)
    if (adiar) {
      /*
        The mutation already entered content, with the anchor and groups at the
        same moment. A write that fails leaves it that way in memory, and the
        next one carries it; the dirty marks reset as in the waiting path, and
        the failure is said in the log, as `#onFrame` would say it.
      */
      void this.#p.vault().updateEmBreve(escrever, janelaMs).catch((erro: unknown) => {
        this.#p.devolverGrupos(grupos)
        this.#p.emitir("status", {
          detail: `gravação do cofre adiada: ${(erro as Error)?.message ?? String(erro)}`,
          level: "error",
          code: "event-failed",
          route: "log",
        })
      })
      return
    }
    try {
      await this.#p.vault().update(escrever)
    } catch (erro) {
      // The same marks that `flush` resets, for the same reason: work stays undone
      // and the next write carries it.
      this.#p.devolverGrupos(grupos)
      throw erro
    }
  }
  #flushTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * A flush in the next microtask, with no one waiting for it. Several
   * requests at the same instant give one. See the end of `#sendPayload`.
   */
  gravarJa(): void {
    if (this.#gravacaoJaAgendada) return
    this.#gravacaoJaAgendada = true
    queueMicrotask(() => {
      this.#gravacaoJaAgendada = false
      void this.flush().catch((erro: unknown) => this.falhaAoGravar(erro))
    })
  }
  #gravacaoJaAgendada = false

  /**
   * The write a send waits for before its frame leaves, shared by the sends that
   * reach this point in the same turn of the event loop (hotfix 1.3.13).
   *
   * Sends to different channels at once (the profile at connection, see
   * `publishProfile`) each wrote the whole vault, one after the other: the
   * shared write in the vault only joins callers that arrive while a write is in
   * flight, and the encryption is synchronous, so they never overlapped. Here
   * they wait for one `flush` at the end of the turn. Each send has its ratchet
   * and group in memory before it asks, so the one write holds all of them, and
   * no frame leaves before it is on disk. `flush` called directly (the page
   * leaving, closing the app) does not pass here and still writes at once.
   */
  flushDosEnvios(): Promise<void> {
    if (this.#flushDosEnviosArmado) return this.#flushDosEnviosArmado
    // `cederAVez`, not `setTimeout(0)`: a hidden tab throttles timers to 1 s, and
    // to 1 per minute after 5 minutes in Chromium, which would stretch a series
    // of sends (a state cascade for someone joining) to many minutes.
    const armado = cederAVez().then(() => {
      // Cleared BEFORE the flush: a send that arrives from here on is not in its snapshot.
      this.#flushDosEnviosArmado = null
      return this.flush()
    })
    this.#flushDosEnviosArmado = armado
    return armado
  }
  #flushDosEnviosArmado: Promise<void> | null = null

  /** Batch flush `FLUSH_MS` later, if none is already scheduled. */
  agendarGravacao(): void {
    if (this.#flushTimer) return
    /*
      During a recovery, the recovery window and not `FLUSH_MS` (12/11/2026).
      Every event a recovery opens marks its group dirty, and this timer wrote
      the whole vault every 1.5 s through a long recovery: on a phone, tens of
      writes of 0.5 to 1 s. What must be on disk at once (our sends, commits,
      key packages) does not come through here: it writes itself.
    */
    const aRecuperar = this.#p.aRecuperar()
    this.#flushTimer = setTimeout(() => {
      this.#flushTimer = null
      // The failure must be handled HERE, and there is nowhere else to handle it:
      // no one is waiting for this promise. See `falhaAoGravar`.
      void this.#p.preExportar()
        .then(() => this.flush())
        .catch((erro: unknown) => this.falhaAoGravar(erro))
      /*
        Outside a recovery, `FLUSH_MS` or the vault's own window when it grew
        because the snapshot is slow (see
        `Vault.janelaDaGravacao`): this batch carries only what the server
        gives back, like the vault's deferred write.
      */
    }, aRecuperar ? this.#p.janelaDaRecuperacao() : Math.max(this.#p.flushMs(), this.#p.vault().janelaDaGravacao))
  }

  /**
   * The flush timer, disarmed.
   *
   * It exists in two places, exit and drop secrets, and the decision is the
   * same in both: whoever closes the door does not leave a clock running behind.
   */
  cancelarFlushAdiado(): void {
    if (!this.#flushTimer) return
    clearTimeout(this.#flushTimer)
    this.#flushTimer = null
  }

  /**
   * A recording that failed with no one waiting for the promise.
   *
   * The timer-delayed flush has no one to wait for it: `#persistGroup`
   * drops it with a `void` and moves on. Without this, a vault rejection,    * and realistically it's IndexedDB full, on an account uploading photos, would show up
   * as `unhandledrejection` in the live app, not just in tests. What the
   * user saw was nothing: no warning, no write, and messages disappearing
   * on every reload.
   *
   * We don't retry here on purpose. The `flush` resets dirty marks
   * before throwing, so the work stays undone and the next change
   * sets another timer, which is the right moment, because that's when
   * there's more to write. Retrying 1,5 em 1,5 segundos against a full disk
   * would waste battery getting the same rejection, and one warning per second.
   *
   * The full-disk message interrupts because only the user can fix it
   * (delete photos, or conversations). Everything else, a vault already closed, which is what
   * remains in a timer that escapes `disconnect()`, is mechanical, and
   * mechanics go to the log. Same rules as `#connected`, with
   * invite keys and catch-up.
   */
  falhaAoGravar(erro: unknown): void {
    const mensagem = erro instanceof Error ? erro.message : String(erro)
    const cheio = mensagem.includes("storage is full")
    this.#p.emitir("status", {
      detail: cheio ? mensagem : `could not save to the vault: ${mensagem}`,
      level: "error",
      code: "persist-failed",
      route: cheio ? "toast" : "log",
    })
  }

  async flush(): Promise<void> {
    if (catchUpCostSink()) {
      const desde = costNow()
      try {
        return await this.#flushAgora()
      } finally {
        addCatchUpCost("flush", costNow() - desde)
      }
    }
    return this.#flushAgora()
  }

  async #flushAgora(): Promise<void> {
    // Key packages are tracked separately from groups. They change without any
    // group changing — publishing a batch, or burning one on a join — and an
    // early return that only looked at `#dirty` meant their private halves were
    // never written. The symptom is brutal and silent: the pool on the server
    // looks healthy, but after a restart no invitation can be accepted, because
    // the half needed to answer a Welcome was never persisted.
    // Nothing of any contributor in memory. See `#contribuintes`.
    if (!this.#p.haPorGravar(false)) {
      /*
        Nothing dirty does not mean nothing to write: the live path already
        put groups and anchor in content, and writing them may be deferred
        (`rememberSeq` with `adiar`). A `flush` always ends with disk equal
        to memory, and some depend on it: the send that just spent a ratchet
        generation, the page exit, the app close.
      */
      await this.#p.vault().gravarAdiada()
      return
    }

    const pending = this.#p.tirarGrupos()
    const marcas = this.#p.tirarMarcas()

    let marcaOnline = 0
    try {
      await this.#p.vault().update((contents) => {
        marcaOnline = this.#p.escreverTudo(contents, pending, marcas)
      })
    } catch (error) {
      /**
       * A failed write must leave the work outstanding, not consumed.
       *
       * The dirty set was cleared before the write — so a rejection (a full
       * IndexedDB quota is the realistic one, on an account carrying real
       * photos) used to mean the channel was quietly dropped from the list of
       * things to save. Its group state had already advanced in memory, and
       * the only copy of that advance now lived in a tab that could be closed
       * at any moment. Putting the marks back means the next flush tries
       * again, and the caller still learns it failed.
       */
      this.#p.devolverGrupos(pending)
      this.#p.devolverMarcas(marcas)
      throw error
    }
    this.#p.marcaOnlineGravada(marcaOnline)
  }
}
