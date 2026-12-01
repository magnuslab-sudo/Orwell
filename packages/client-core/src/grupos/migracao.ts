import { estadoInteiro } from "@enclave/crypto"
import { fromBase64, toBase64 } from "@enclave/protocol"
import type { Vault } from "../vault.js"
import { chaveDoRegisto, FORMA_COMPACTA, FORMA_INTEIRA } from "./armazemDeGrupos.js"

/**
 * The move of a vault's groups into the group store, at unlock, before any
 * group is read (1.3.41). See `armazemDeGrupos.ts` for the store.
 *
 * Crash safe, resumable, verified, reversible:
 *
 *   1. COPY. One vault write: every inline group becomes a record (the bytes as
 *      they are, full ts-mls form), and the vault names the records AND keeps the
 *      inline copy, with the mark `migracaoDosGrupos.copiados`. A crash before
 *      this write leaves the version 3 vault as it was; on the desktop the
 *      records a cut write left behind are collected by a later write.
 *   2. VERIFY. Each record is read back FROM DISK, opened, and compared byte for
 *      byte with the inline copy. Any difference (or a record that does not read)
 *      undoes the move: one write takes the names out and keeps the inline copy,
 *      and the vault stays a version 3 vault. Nothing is lost either way.
 *   3. DROP. One vault write takes the inline copy out and the mark with it.
 *
 * A crash between 1 and 3 leaves the mark: the next unlock starts again from the
 * inline copy, which is still the truth (no group was used in between), so it
 * is the same move again with new generations.
 *
 * Reversible for one release: with `GRUPOS_NO_ARMAZEM` false (a rollback
 * build), the move runs backwards: every record goes back inline in the full
 * form, the names go, and the vault is written as version 3, which 1.3.40 opens.
 */
export const GRUPOS_NO_ARMAZEM = true

export type DesfechoDaMigracao =
  | { feito: "nada" }
  | { feito: "movidos"; canais: number }
  | { feito: "desfeita"; motivo: string; canal: string }
  | { feito: "devolvidos"; canais: number }
  | { feito: "opacos"; canais: number }

export async function migrarGrupos(vault: Vault, noArmazem: boolean = GRUPOS_NO_ARMAZEM): Promise<DesfechoDaMigracao> {
  const armazem = vault.grupos
  if (!armazem || !vault.unlocked) return { feito: "nada" }
  await vault.gruposProntos()
  if (!noArmazem) return devolver(vault)
  const movido = await mover(vault)
  if (movido.feito === "desfeita") return movido
  const opacos = await tornarOpacos(vault)
  return opacos.feito === "nada" ? movido : opacos
}

/**
 * The 1.3.41 record names carry the channel address in the clear (on the
 * desktop, as file names). This gives every record an opaque name (1.3.43,
 * so the disk no longer lists the channels), once, at unlock, before any group is read:
 *
 *   1. READ every record under its old name. One that does not read stops the
 *      move: the vault stays as it is, and the next unlock tries again.
 *   2. WRITE, in one vault write: the mark `opacos`, and each group again under
 *      its opaque name (the next generation). The old records stay on disk
 *      (`reter`) until the next step.
 *   3. VERIFY from disk, byte for byte. A difference puts the old names back in
 *      one write; the old records were never deleted. Otherwise the old records
 *      go with the next write.
 *
 * A crash at any point leaves a vault that names records on disk: before step 2
 * the old ones, after it the new ones (and the old ones, collected later).
 */
async function tornarOpacos(vault: Vault): Promise<DesfechoDaMigracao> {
  const armazem = vault.grupos!
  const grupos = vault.contents.gruposNoArmazem
  if (!grupos || grupos.opacos) return { feito: "nada" }
  const antes = { ...grupos.canais }
  const lidos = new Map<string, { forma: number; bytes: Uint8Array }>()
  for (const canal of Object.keys(antes)) {
    let lido: { forma: number; bytes: Uint8Array } | null = null
    try {
      lido = await armazem.lerDoDisco(vault.contents, canal)
    } catch {
      lido = null
    }
    if (!lido) return { feito: "desfeita", motivo: "old record does not read", canal }
    lidos.set(canal, lido)
  }
  armazem.reter(Object.entries(antes).map(([canal, g]) => chaveDoRegisto(canal, g)))
  try {
    try {
      await vault.update((contents) => {
        const g = contents.gruposNoArmazem!
        g.opacos = true
        for (const [canal, lido] of lidos) armazem.guardar(contents, canal, lido.bytes, lido.forma)
      })
    } catch (erro) {
      const g = vault.contents.gruposNoArmazem!
      delete g.opacos
      g.canais = { ...antes }
      return { feito: "desfeita", motivo: `opaque names not written: ${(erro as Error)?.message ?? String(erro)}`, canal: Object.keys(antes)[0] ?? "" }
    }
    for (const [canal, lido] of lidos) {
      let motivo: string | null = null
      try {
        const deNovo = await armazem.lerDoDisco(vault.contents, canal)
        if (!deNovo) motivo = "record missing"
        else if (deNovo.forma !== lido.forma || !iguais(deNovo.bytes, lido.bytes)) motivo = "record differs"
      } catch {
        motivo = "record does not open"
      }
      if (motivo !== null) {
        await vault.update((contents) => {
          const g = contents.gruposNoArmazem!
          delete g.opacos
          g.canais = { ...antes }
        })
        return { feito: "desfeita", motivo, canal }
      }
    }
  } finally {
    armazem.soltar()
  }
  return { feito: "opacos", canais: lidos.size }
}

async function mover(vault: Vault): Promise<DesfechoDaMigracao> {
  const armazem = vault.grupos!
  const inline = { ...vault.contents.groups }
  const canais = Object.keys(inline)
  if (canais.length === 0) {
    // Nothing inline: a vault already moved, or one with no group yet. The second starts in the store.
    if (vault.contents.migracaoDosGrupos || !vault.contents.gruposNoArmazem) {
      const tinhaNomes = vault.contents.gruposNoArmazem !== undefined
      try {
        await vault.update((c) => {
          delete c.migracaoDosGrupos
          armazem.iniciar(c)
        })
      } catch {
        // Not written: a vault that had no names keeps none in memory, so its groups stay inline until a start that can write.
        if (!tinhaNomes) delete vault.contents.gruposNoArmazem
      }
    }
    return { feito: "nada" }
  }

  // 1. Copy: the records and their names, with the inline copy kept.
  try {
    await vault.update((contents) => {
      for (const canal of canais) {
        armazem.guardar(contents, canal, fromBase64(inline[canal]!), FORMA_INTEIRA)
        contents.groups[canal] = inline[canal]!
      }
      contents.migracaoDosGrupos = { copiados: true }
    })
  } catch (erro) {
    /*
      The copy did not reach the disk (a tab that lost the vault, a full disk).
      Memory goes back to the inline groups alone, so this session keeps
      writing them inline, and the next unlock moves them. Leaving the names in
      memory would let this session write newer groups into the store while the
      disk's inline copy stayed older: the next move would bring that older
      copy back over them.
    */
    const contents = vault.contents
    delete contents.gruposNoArmazem
    delete contents.migracaoDosGrupos
    for (const canal of canais) contents.groups[canal] = inline[canal]!
    return { feito: "desfeita", motivo: `copy not written: ${(erro as Error)?.message ?? String(erro)}`, canal: canais[0]! }
  }

  // 2. Verify, from disk.
  for (const canal of canais) {
    let motivo: string | null = null
    try {
      const lido = await armazem.lerDoDisco(vault.contents, canal)
      if (!lido) motivo = "record missing"
      else if (!iguais(lido.bytes, fromBase64(inline[canal]!))) motivo = "record differs"
    } catch {
      motivo = "record does not open"
    }
    if (motivo !== null) {
      await vault.update((contents) => {
        delete contents.gruposNoArmazem
        delete contents.migracaoDosGrupos
        for (const c of canais) contents.groups[c] = inline[c]!
      })
      return { feito: "desfeita", motivo, canal }
    }
  }

  // 3. Drop the inline copy.
  await vault.update((contents) => {
    for (const canal of canais) if (contents.groups[canal] === inline[canal]) delete contents.groups[canal]
    delete contents.migracaoDosGrupos
  })
  return { feito: "movidos", canais: canais.length }
}

async function devolver(vault: Vault): Promise<DesfechoDaMigracao> {
  const armazem = vault.grupos!
  const nomes = vault.contents.gruposNoArmazem?.canais
  if (!nomes) return { feito: "nada" }
  const devolvidos: Record<string, string> = {}
  for (const canal of Object.keys(nomes)) {
    const lido = await armazem.ler(vault.contents, canal)
    // A record that does not read is a lost group in either build; the seat repair asks for it again.
    if (!lido) continue
    devolvidos[canal] = toBase64(lido.forma === FORMA_COMPACTA ? estadoInteiro(lido.bytes) : lido.bytes)
  }
  await vault.update((contents) => {
    for (const [canal, blob] of Object.entries(devolvidos)) if (contents.groups[canal] === undefined) contents.groups[canal] = blob
    delete contents.gruposNoArmazem
    delete contents.migracaoDosGrupos
  })
  return { feito: "devolvidos", canais: Object.keys(devolvidos).length }
}

function iguais(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
