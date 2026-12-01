import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { hmac } from "@noble/hashes/hmac.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { fromBase64, toBase64 } from "@enclave/protocol"
import type { VaultContents } from "../vault.js"

/**
 * The group store (1.3.41, A-023 and A-118): each channel's MLS group as its own
 * sealed record next to the vault, out of the vault's one JSON.
 *
 * Why. The vault carried every group as a base64 string inside the JSON: in a
 * room of 400 that is 2.85 MB per group, held in memory beside the decoded state
 * for the whole session, parsed on every unlock and serialized again on every
 * write. The heaviest accounts died of it on phones.
 *
 * The rule that cannot bend: the group on disk is never behind the anchor
 * (`lastSeq`) on disk. The 12/9/2026 epoch loss came from writing them apart.
 * So the records are written copy on write, and only inside the vault's own
 * write:
 *
 *   - a group that changed gets a NEW record, keyed by channel and generation
 *     (`<generation>.<channel>`), sealed now, kept in memory until a vault write
 *     carries it;
 *   - the vault holds, per channel, the generation that is current
 *     (`contents.gruposNoArmazem.canais`), and it is written in the same backend
 *     call as the records (`VaultBackend.write(bytes, lote)`): on the web one
 *     IndexedDB transaction, fenced like the vault; on the desktop the record files
 *     first, then the vault's atomic rename, then the deletions;
 *   - a record is deleted only by a write whose vault no longer names it.
 *
 * Whatever instant a crash cuts, the vault on disk names records that are on
 * disk, and they hold the groups as they were when that vault's anchors were
 * written. A record left over by a write that never finished is collected by
 * the next write.
 *
 * Sealed with XChaCha20-Poly1305 under a key of its own, kept inside the vault
 * (`gruposNoArmazem.chave`), so a password change re-seals only the vault. The
 * record's key is the additional data: a record copied under another channel or
 * generation does not open.
 *
 * What a record holds: the group's bytes in the form the caller gave
 * (`FORMA_COMPACTA`, from `@enclave/crypto` `exportarCompacto`, or the full
 * ts-mls form a migration copies as it is).
 */

/** The backend side: where the records live. Optional on `VaultBackend` (`grupos`); writes go with the vault's. */
export interface RegistosDeGrupos {
  /** Every record key of this account. */
  listar(): Promise<string[]>
  ler(chave: string): Promise<Uint8Array | null>
}

/** The records a vault write carries: written in the same call, deleted after (or in the same transaction). */
export interface LoteDeGrupos {
  readonly gravar: ReadonlyArray<readonly [string, Uint8Array]>
  readonly apagar: readonly string[]
}

export interface GruposNoArmazem {
  /** The records' key, base64url, 32 bytes. */
  chave: string
  /** Channel to its current generation. */
  canais: Record<string, number>
  /**
   * The record names on disk are opaque (1.3.43): an HMAC of channel and
   * generation under a key derived from `chave`, so the disk shows no channel
   * address. Absent: the 1.3.41 names, `<generation>.<channel>`, which
   * `tornarOpacos` (migracao.ts) moves once. A vault with opaque names is written
   * as version 5: an older build refuses it instead of finding no groups.
   */
  opacos?: true
}

export const FORMA_INTEIRA = 0
export const FORMA_COMPACTA = 1
const VERSAO_DO_REGISTO = 1

/** The 1.3.41 record name, with the channel in the clear. Read only to move it (`tornarOpacos`). */
export function chaveDoRegisto(canal: string, geracao: number): string {
  return `${geracao}.${canal}`
}

/** The last name key derived, so a write naming a hundred records derives it once. */
let chaveDosNomes: { de: string; k: Uint8Array } | null = null

/**
 * The name of this channel's record at this generation, as it is on disk: opaque
 * when the vault says so (`opacos`), the 1.3.41 form otherwise. Opaque: 32
 * characters of base64url (24 bytes of HMAC-SHA-256 under a key derived from the
 * records' key, which lives only inside the vault). Same channel and generation,
 * same name; no channel can be read back from it.
 */
export function nomeDoRegisto(grupos: Pick<GruposNoArmazem, "chave" | "opacos">, canal: string, geracao: number): string {
  if (!grupos.opacos) return chaveDoRegisto(canal, geracao)
  if (chaveDosNomes?.de !== grupos.chave) {
    const chave = fromBase64(grupos.chave)
    chaveDosNomes = { de: grupos.chave, k: hmac(sha256, chave, codificador.encode("orwell-group-record-name-v1")) }
    chave.fill(0)
  }
  return toBase64(hmac(sha256, chaveDosNomes.k, codificador.encode(`${geracao}\0${canal}`)).subarray(0, 24))
}

export function lerChaveDoRegisto(chave: string): { canal: string; geracao: number } | null {
  const ponto = chave.indexOf(".")
  if (ponto <= 0) return null
  const geracao = Number(chave.slice(0, ponto))
  if (!Number.isSafeInteger(geracao) || geracao < 0) return null
  return { canal: chave.slice(ponto + 1), geracao }
}

const codificador = new TextEncoder()

export function selarRegisto(chave: Uint8Array, nome: string, forma: number, bytes: Uint8Array): Uint8Array {
  const claro = new Uint8Array(1 + bytes.length)
  claro[0] = forma
  claro.set(bytes, 1)
  const nonce = crypto.getRandomValues(new Uint8Array(24))
  const cifrado = xchacha20poly1305(chave, nonce, codificador.encode(nome)).encrypt(claro)
  claro.fill(0)
  const registo = new Uint8Array(1 + 24 + cifrado.length)
  registo[0] = VERSAO_DO_REGISTO
  registo.set(nonce, 1)
  registo.set(cifrado, 25)
  return registo
}

export function abrirRegisto(chave: Uint8Array, nome: string, registo: Uint8Array): { forma: number; bytes: Uint8Array } {
  if (registo.length < 1 + 24 + 16 + 1 || registo[0] !== VERSAO_DO_REGISTO) throw new Error("group record does not read")
  const claro = xchacha20poly1305(chave, registo.subarray(1, 25), codificador.encode(nome)).decrypt(registo.subarray(25))
  return { forma: claro[0]!, bytes: claro.slice(1) }
}

/** Every channel with a group on this device: in the vault's JSON (before the move) or in the store. */
export function canaisComGrupo(contents: Pick<VaultContents, "groups" | "gruposNoArmazem">): string[] {
  const canais = new Set(Object.keys(contents.groups))
  for (const canal of Object.keys(contents.gruposNoArmazem?.canais ?? {})) canais.add(canal)
  return [...canais]
}

/**
 * What names this channel's group in the vault: the inline blob, or the store's
 * generation. Changes exactly when the group is written again. For tests and
 * diagnostics; `undefined` without a group.
 */
export function marcaDoGrupo(contents: Pick<VaultContents, "groups" | "gruposNoArmazem">, canal: string): string | number | undefined {
  return contents.groups[canal] ?? contents.gruposNoArmazem?.canais[canal]
}

/** This channel has a group on this device, inline or in the store. */
export function temGrupo(contents: Pick<VaultContents, "groups" | "gruposNoArmazem">, canal: string): boolean {
  return contents.groups[canal] !== undefined || contents.gruposNoArmazem?.canais[canal] !== undefined
}

/**
 * The store of one open vault. Made by the vault when its backend has records
 * (`VaultBackend.grupos`); forgotten on lock.
 */
export class ArmazemDeGrupos {
  readonly #backend: RegistosDeGrupos
  /** Sealed records not yet carried by a successful vault write. */
  readonly #porGravar = new Map<string, Uint8Array>()
  /** Record keys known to be on disk: listed on open, then kept by every confirmed write. */
  #noDisco = new Set<string>()
  /** Records the writes must not collect yet: the old names while `tornarOpacos` verifies the new ones. */
  readonly #retidos = new Set<string>()
  #aberto = false

  constructor(backend: RegistosDeGrupos) {
    this.#backend = backend
  }

  /** Lists what is on disk. Before any write that should collect leftovers. */
  async abrir(): Promise<void> {
    const chaves = await this.#backend.listar()
    for (const chave of chaves) this.#noDisco.add(chave)
    this.#aberto = true
  }

  get aberto(): boolean {
    return this.#aberto
  }

  /**
   * The group of this channel into the store, inside a vault mutation: a new
   * generation, sealed now, carried by the next write. The JSON copy goes.
   */
  /** This vault keeps its groups in the store from now on, with a key of their own. Idempotent. */
  iniciar(contents: VaultContents): GruposNoArmazem {
    return (contents.gruposNoArmazem ??= { chave: toBase64(crypto.getRandomValues(new Uint8Array(32))), canais: {}, opacos: true })
  }

  guardar(contents: VaultContents, canal: string, bytes: Uint8Array, forma: number = FORMA_COMPACTA): void {
    const grupos = this.iniciar(contents)
    const geracao = (grupos.canais[canal] ?? -1) + 1
    const nome = nomeDoRegisto(grupos, canal, geracao)
    const chave = fromBase64(grupos.chave)
    this.#porGravar.set(nome, selarRegisto(chave, nome, forma, bytes))
    chave.fill(0)
    grupos.canais[canal] = geracao
    delete contents.groups[canal]
  }

  /** The channel has no group any more: neither in the JSON nor in the store. Its records go with the next write. */
  esquecer(contents: VaultContents, canal: string): void {
    delete contents.groups[canal]
    if (contents.gruposNoArmazem) delete contents.gruposNoArmazem.canais[canal]
  }

  /**
   * What the next vault write carries, taken in the same synchronous step as
   * its snapshot of the contents: every record that is not yet on disk and
   * that this snapshot names, and every record on disk this snapshot no longer
   * names.
   */
  lote(contents: VaultContents): LoteDeGrupos {
    const grupos = contents.gruposNoArmazem
    const actuais = new Set(grupos ? Object.entries(grupos.canais).map(([canal, g]) => nomeDoRegisto(grupos, canal, g)) : [])
    // Records a migration still needs on disk (`reter`) count as named until it lets them go.
    for (const nome of this.#retidos) actuais.add(nome)
    const gravar: [string, Uint8Array][] = []
    for (const [nome, registo] of this.#porGravar) if (actuais.has(nome)) gravar.push([nome, registo])
    // A record only this memory held, already superseded by a newer one, never needs to reach the disk.
    for (const nome of [...this.#porGravar.keys()]) if (!actuais.has(nome)) this.#porGravar.delete(nome)
    // Collect only once the disk was listed: before that, a leftover cannot be told from a record of this vault.
    const apagar = this.#aberto ? [...this.#noDisco].filter((nome) => !actuais.has(nome)) : []
    return { gravar, apagar }
  }

  /** The write that carried this batch reached the disk. */
  confirmar(lote: LoteDeGrupos): void {
    for (const [nome, registo] of lote.gravar) {
      this.#noDisco.add(nome)
      if (this.#porGravar.get(nome) === registo) this.#porGravar.delete(nome)
    }
    for (const nome of lote.apagar) this.#noDisco.delete(nome)
  }

  /** This channel's group as stored, opened: from memory if no write carried it yet, otherwise from disk. Null without one. */
  async ler(contents: VaultContents, canal: string): Promise<{ forma: number; bytes: Uint8Array } | null> {
    const inline = contents.groups[canal]
    if (inline !== undefined) return { forma: FORMA_INTEIRA, bytes: fromBase64(inline) }
    const grupos = contents.gruposNoArmazem
    const geracao = grupos?.canais[canal]
    if (!grupos || geracao === undefined) return null
    const nome = nomeDoRegisto(grupos, canal, geracao)
    const registo = this.#porGravar.get(nome) ?? (await this.#backend.ler(nome))
    if (!registo) return null
    const chave = fromBase64(grupos.chave)
    try {
      return abrirRegisto(chave, nome, registo)
    } finally {
      chave.fill(0)
    }
  }

  /** Only from disk, never from memory: the migration's read-back. */
  async lerDoDisco(contents: VaultContents, canal: string): Promise<{ forma: number; bytes: Uint8Array } | null> {
    const grupos = contents.gruposNoArmazem
    const geracao = grupos?.canais[canal]
    if (!grupos || geracao === undefined) return null
    const nome = nomeDoRegisto(grupos, canal, geracao)
    const registo = await this.#backend.ler(nome)
    if (!registo) return null
    const chave = fromBase64(grupos.chave)
    try {
      return abrirRegisto(chave, nome, registo)
    } finally {
      chave.fill(0)
    }
  }

  /** Keep these records on disk through the next writes, named or not, until `soltar`. */
  reter(nomes: Iterable<string>): void {
    for (const nome of nomes) this.#retidos.add(nome)
  }

  soltar(): void {
    this.#retidos.clear()
  }

  /** How many sealed bytes wait for a write. For the memory budget and the diagnostics. */
  get bytesPorGravar(): number {
    let total = 0
    for (const registo of this.#porGravar.values()) total += registo.length
    return total
  }
}
