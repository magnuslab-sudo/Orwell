import { epochOf, exportSession, importarCompactoCom, loadSuite, type GroupSession } from "@enclave/crypto"
import { toBase64 } from "@enclave/protocol"
import { cederAVez, type VaultContents } from "../vault.js"
import { canaisComGrupo } from "./armazemDeGrupos.js"
import { escreverGrupo as gravarGrupoNoCofre, lerBytesDoGrupo, lerGrupo, prepararGrupo } from "./gruposNoCofre.js"
import { migrarGrupos } from "./migracao.js"
import type { PortaDaGuarda } from "../sessao/portas.js"

/**
 * The live MLS groups of this device, with one owner (D9 split, stage E3): the
 * map, its deferred writes and the export to the vault. Every read and every
 * assignment of a group goes through here. The group store (1.3.41) is its
 * durable backend. Moved from `session.ts` as it was.
 */
export class GuardaDosGrupos {
  readonly #p: PortaDaGuarda

  constructor(porta: PortaDaGuarda) {
    this.#p = porta
  }
  #groups = new Map<string, GroupSession>()
  /**
   * Groups kept as their stored bytes, not decoded (1.4.0, phones, decision
   * D2): the groups of private rooms this device has not used since it opened.
   * The first `grupoDe` decodes one from these bytes, synchronously, so nothing
   * changes for the code that asks. Membership (`temGrupo`, `canaisDosGrupos`)
   * counts them. See `restaurar`.
   */
  #selados = new Map<string, { bytes: Uint8Array; epoca: bigint }>()
  /** The suite the sealed groups decode with, loaded before the first one is sealed. */
  #suiteDosSelados: GroupSession["suite"] | null = null

  /*
    The only accesses to `#groups` (D9 split, stage E3 seam): the map gets one
    owner here before it moves to `grupos/guardaDosGrupos.ts`. Each does
    exactly what the Map call did.
  */
  grupoDe(canal: string): GroupSession | undefined {
    return this.#groups.get(canal) ?? this.#acordar(canal)
  }
  /**
   * Is the group of this channel still here?
   *
   * Asked before writing what came out of a wait (`Session.#persistAdvance`, 1.4.22).
   * Opening a frame, sealing one and waiting for a commit's verdict all take time, and
   * the channel can be forgotten meanwhile: deleted, left, or closed by its tombstone.
   * Writing the result then put the group back, with no history and no mark left to
   * finish the job: a deleted community came back to the list of whoever deleted it
   * when the server had one more event after the tombstone.
   */
  temGrupo(canal: string): boolean {
    return this.#groups.has(canal) || this.#selados.has(canal)
  }
  assentarGrupo(canal: string, grupo: GroupSession): Map<string, GroupSession> {
    this.#selados.delete(canal)
    return this.#groups.set(canal, grupo)
  }
  tirarDoMapa(canal: string): boolean {
    const selado = this.#selados.delete(canal)
    return this.#groups.delete(canal) || selado
  }
  canaisDosGrupos(): IterableIterator<string> {
    if (this.#selados.size === 0) return this.#groups.keys()
    return new Set([...this.#groups.keys(), ...this.#selados.keys()]).values()
  }
  /**
   * The epoch of this channel's group, live or sealed, without decoding a sealed
   * one (its epoch was read when it was sealed). The connection's epoch floor reads it.
   */
  epocaDe(canal: string): bigint | undefined {
    const vivo = this.#groups.get(canal)
    return vivo !== undefined ? epochOf(vivo) : this.#selados.get(canal)?.epoca
  }
  /**
   * The channels whose group is decoded now: the sweeps that run on every
   * connection (resends, announcements, profile requests, history between
   * devices) walk these, so they never open a group a phone keeps sealed.
   */
  canaisVivos(): MapIterator<string> {
    return this.#groups.keys()
  }
  /** Whether this channel's group is kept sealed (not decoded) right now. */
  selado(canal: string): boolean {
    return this.#selados.has(canal)
  }
  /** How many groups are kept sealed (not decoded) right now. For diagnostics and tests. */
  quantosSelados(): number {
    return this.#selados.size
  }
  /**
   * A sealed group, decoded now and made live. A record that does not decode is
   * dropped, as `restaurar` drops one: the channel then reads as one with no group.
   */
  #acordar(canal: string): GroupSession | undefined {
    const bytes = this.#selados.get(canal)?.bytes
    if (bytes === undefined || this.#suiteDosSelados === null) return undefined
    this.#selados.delete(canal)
    try {
      const grupo = importarCompactoCom(this.#suiteDosSelados, canal, bytes)
      this.#groups.set(canal, grupo)
      return grupo
    } catch {
      return undefined
    }
  }
  gruposVivos(): MapIterator<GroupSession> {
    return this.#groups.values()
  }
  paresDosGrupos(): Map<string, GroupSession> {
    return this.#groups
  }
  quantosGrupos(): number {
    return this.#groups.size + this.#selados.size
  }
  largarTodosOsGrupos(): void {
    this.#groups.clear()
    this.#selados.clear()
  }

  /**
   * The groups of a deferred write, kept as they are NOW and serialized only when
   * the vault is written (hotfix 1.3.12).
   *
   * `exportSession` of a group of 100 leaves costs a few ms, and the live path ran
   * it on every event: a burst of ~500 frames from old admins was 1.3 s of page
   * thread in a 100-member room (`scripts/medir-sala-carregada.mjs`), and grows
   * with the tree. A `GroupSession` is never changed in place (each event gives a
   * new one), so the reference taken here, next to the anchor written into the
   * contents in the same mutation, serializes later to the same bytes it would
   * have had now: the anchor and the group on disk still match.
   */
  #gruposAdiados = new Map<string, GroupSession>()

  /** A deferred group is forgotten (the channel left, or read again from the vault). */
  largarAdiado(canal: string): void {
    this.#gruposAdiados.delete(canal)
  }

  /** Every deferred group is forgotten (reset, wipe). */
  largarAdiados(): void {
    this.#gruposAdiados.clear()
  }

  /**
   * Only the BYTES wait for the write. The channel card goes in now, in the same
   * mutation as before (review finding 3): it is state the session reads at once
   * (`fichaDoCanal`), and its notice to siblings must not run inside the vault's
   * serialization.
   */
  adiarGrupos(contents: VaultContents, canais: readonly string[]): void {
    for (const canal of canais) {
      const session = this.grupoDe(canal)
      if (!session) continue
      this.#gruposAdiados.set(canal, session)
      this.#p.escreverFicha(contents, canal, session)
    }
  }

  /** Called by the vault right before it serializes: the bytes, and nothing else. See `#gruposAdiados`. */
  escreverGruposAdiados(contents: VaultContents): void {
    if (this.#gruposAdiados.size === 0) return
    const adiados = [...this.#gruposAdiados]
    this.#gruposAdiados.clear()
    // Into the group store when the vault has one (1.3.41), into the JSON otherwise.
    for (const [canal, session] of adiados) gravarGrupoNoCofre(this.#p.vault(), contents, canal, session, this.#exportados)
  }

  /**
   * A group's bytes for the vault, kept by the state object they came from
   * (return from a minimized window).
   *
   * Every MLS operation gives a new state object (ts-mls never changes one in
   * place), so the same object always encodes to the same bytes. A write after
   * a long absence exported every group that changed in one task (680 ms on a
   * slow laptop in a room of 400), right when the person came back.
   * `preExportar` now does it a group at a time, before the write; the write
   * reuses what is here and exports only what changed since.
   */
  exportar(session: GroupSession): string {
    let bytes = this.#exportados.get(session.state)
    if (typeof bytes !== "string") {
      bytes = toBase64(exportSession(session))
      this.#exportados.set(session.state, bytes)
    }
    return bytes
  }

  #exportados = new WeakMap<object, Uint8Array | string>()

  /**
   * Before a batched write: export the changed groups one at a time, yielding
   * between them, so the write's snapshot (which must stay in one task) only
   * reuses them. Changes that arrive meanwhile give a new state, which the
   * snapshot exports itself: the anchor never gets ahead of its group.
   */
  async preExportar(): Promise<void> {
    const canais = new Set<string>([...this.#gruposAdiados.keys(), ...this.#p.sujos()])
    for (const canal of canais) {
      const session = this.#gruposAdiados.get(canal) ?? this.grupoDe(canal)
      if (!session || this.#exportados.has(session.state)) continue
      prepararGrupo(this.#p.vault(), this.#p.vault().contents, session, this.#exportados)
      await cederAVez()
    }
  }

  /** The in-memory state of these channels, for inside a vault write. */
  escreverGrupos(contents: VaultContents, canais: string[]): void {
    for (const canal of canais) {
      const session = this.grupoDe(canal)
      if (!session) continue
      // Newer than anything deferred for this channel: the deferred copy must not overwrite it.
      this.#gruposAdiados.delete(canal)
      this.escreverGrupo(contents, canal, session)
    }
  }

  escreverGrupo(contents: VaultContents, canal: string, session: GroupSession): void {
    gravarGrupoNoCofre(this.#p.vault(), contents, canal, session, this.#exportados)
    this.#p.escreverFicha(contents, canal, session)
  }

  /**
   * Every group of the vault into the map, at each connection (`Session.restore`).
   *
   * First the move into the group store (1.3.41, once; see `migracao.ts`). Then
   * each channel with a group, read from the store or the JSON and decoded tight
   * (`lerGrupo`: a group no longer pins its input bytes, A-118). A group that
   * fails to decode is dropped rather than fatal: one corrupt channel must not
   * stop the app from opening the other twenty.
   */
  async restaurar(selar?: (canal: string) => boolean): Promise<{ restored: string[]; failed: string[] }> {
    const vault = this.#p.vault()
    await migrarGrupos(vault)
    const contents = vault.contents
    const restored: string[] = []
    const failed: string[] = []
    for (const channel of canaisComGrupo(contents)) {
      /*
        What is already live in memory does not get replaced by what is in
        the vault.

        This runs on every connection, not just the first. Everything the
        vault has came out of memory, so memory is always equal or ahead, and
        restoring the vault over it would undo, on every network drop, what had
        been applied since the last write. A commit undone that way leaves the
        device one epoch behind with the anchor already past it: the partition.
      */
      if (this.temGrupo(channel)) {
        restored.push(channel)
        continue
      }
      try {
        // A group this device need not decode yet (phones, 1.4.0): its bytes only. See `#selados`.
        if (selar?.(channel)) {
          const bytes = await lerBytesDoGrupo(vault, contents, channel)
          if (!bytes) {
            failed.push(channel)
            continue
          }
          this.#suiteDosSelados ??= await loadSuite()
          // Decoded once, for its epoch, and let go: what stays resident is the bytes.
          const epoca = epochOf(importarCompactoCom(this.#suiteDosSelados, channel, bytes))
          this.#selados.set(channel, { bytes, epoca })
          this.largarAdiado(channel)
          restored.push(channel)
          continue
        }
        const grupo = await lerGrupo(vault, contents, channel)
        if (!grupo) {
          failed.push(channel)
          continue
        }
        this.assentarGrupo(channel, grupo)
        // Read from the vault, so anything kept for a deferred write is older than this.
        this.largarAdiado(channel)
        restored.push(channel)
      } catch {
        failed.push(channel)
      }
    }
    return { restored, failed }
  }
}
