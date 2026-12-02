import { exportarCompacto, exportSession, importarCompacto, type GroupSession } from "@enclave/crypto"
import { fromBase64, toBase64 } from "@enclave/protocol"
import type { Vault, VaultContents } from "../vault.js"
import { FORMA_COMPACTA } from "./armazemDeGrupos.js"

/**
 * The two ends the group guard (`GuardaDosGrupos`, D9 stage E3) uses to keep a
 * group on this device (1.3.41): written inside a vault mutation, read at
 * restore. With a backend that has records, the group store in its compact
 * form; without one, the vault JSON as before.
 *
 * `cache`: the bytes already produced for a state object (ts-mls never changes a
 * state in place), so a batch write reuses what `#preExportar` prepared.
 */
export interface CacheDeExportacao {
  get(estado: object): Uint8Array | string | undefined
  set(estado: object, bytes: Uint8Array | string): unknown
}

/** Writes this channel's group into the contents being written. Synchronous: inside `vault.update`. */
export function escreverGrupo(vault: Vault, contents: VaultContents, canal: string, grupo: GroupSession, cache: CacheDeExportacao): void {
  const armazem = vault.grupos
  if (armazem && contents.gruposNoArmazem !== undefined) {
    let bytes = cache.get(grupo.state)
    if (!(bytes instanceof Uint8Array)) {
      bytes = exportarCompacto(grupo)
      cache.set(grupo.state, bytes)
    }
    armazem.guardar(contents, canal, bytes, FORMA_COMPACTA)
    return
  }
  let blob = cache.get(grupo.state)
  if (typeof blob !== "string") {
    blob = toBase64(exportSession(grupo))
    cache.set(grupo.state, blob)
  }
  contents.groups[canal] = blob
}

/** Prepares the bytes `escreverGrupo` will need, outside the write's task. */
export function prepararGrupo(vault: Vault, contents: VaultContents, grupo: GroupSession, cache: CacheDeExportacao): void {
  if (cache.get(grupo.state) !== undefined) return
  if (vault.grupos && contents.gruposNoArmazem !== undefined) cache.set(grupo.state, exportarCompacto(grupo))
  else cache.set(grupo.state, toBase64(exportSession(grupo)))
}

/** This channel's group as stored, decoded tight; null without one. Throws on a record that does not open or decode. */
export async function lerGrupo(vault: Vault, contents: VaultContents, canal: string): Promise<GroupSession | null> {
  const armazem = vault.grupos
  if (armazem) {
    const lido = await armazem.ler(contents, canal)
    return lido ? importarCompacto(canal, lido.bytes) : null
  }
  const inline = contents.groups[canal]
  if (inline === undefined) return null
  return importarCompacto(canal, fromBase64(inline))
}

/**
 * This channel's group as stored, NOT decoded: the bytes `importarCompacto` takes,
 * or null without one (1.4.0, sealed groups on phones). See `GuardaDosGrupos.restaurar`.
 */
export async function lerBytesDoGrupo(vault: Vault, contents: VaultContents, canal: string): Promise<Uint8Array | null> {
  const armazem = vault.grupos
  if (armazem) return (await armazem.ler(contents, canal))?.bytes ?? null
  const inline = contents.groups[canal]
  return inline === undefined ? null : fromBase64(inline)
}

/** The channel has no group on this device any more. Inside `vault.update`. */
export function esquecerGrupo(vault: Vault, contents: VaultContents, canal: string): void {
  delete contents.groups[canal]
  if (vault.grupos) vault.grupos.esquecer(contents, canal)
  else if (contents.gruposNoArmazem) delete contents.gruposNoArmazem.canais[canal]
}
