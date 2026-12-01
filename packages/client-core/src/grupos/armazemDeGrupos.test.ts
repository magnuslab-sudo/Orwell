import { describe, expect, it } from "vitest"
import { fromBase64, toBase64 } from "@enclave/protocol"
import { CofreComGrupos } from "../../testes/cofreComGrupos.js"
import { Vault, versaoLegivel } from "../vault.js"
import { chaveDoRegisto, FORMA_INTEIRA, temGrupo } from "./armazemDeGrupos.js"
import { migrarGrupos } from "./migracao.js"

/**
 * The group store and the move into it (1.3.41). The groups here are opaque
 * bytes: the store never reads them. The real MLS state, and the old vaults,
 * are in `migracao.cofres-antigos.test.ts`.
 */

const FRASE = "frase-passe"

function grupo(n: number, tamanho = 3_000): string {
  const bytes = new Uint8Array(tamanho)
  for (let i = 0; i < tamanho; i++) bytes[i] = (i * 31 + n * 7) & 0xff
  return toBase64(bytes)
}

async function cofreAntigo(canais: number): Promise<{ backend: CofreComGrupos; inline: Record<string, string> }> {
  const backend = new CofreComGrupos()
  const vault = new Vault(backend)
  const inline: Record<string, string> = {}
  for (let i = 0; i < canais; i++) inline[`!sala-${i}:s`] = grupo(i)
  await vault.create(FRASE)
  await vault.update((c) => {
    Object.assign(c.groups, inline)
    c.lastSeq = Object.fromEntries(Object.keys(inline).map((canal, i) => [canal, 100 + i]))
  })
  return { backend, inline }
}

async function abrir(backend: CofreComGrupos): Promise<Vault> {
  const vault = new Vault(backend)
  await vault.unlock(FRASE)
  return vault
}

function versaoNoDisco(backend: CofreComGrupos): number {
  const texto = new TextDecoder().decode(backend.bytes!)
  const json = texto.slice(texto.indexOf("{"))
  return versaoLegivel(JSON.parse(json) as { version?: number })
}

async function gruposLidos(vault: Vault): Promise<Record<string, string>> {
  const lidos: Record<string, string> = {}
  for (const canal of [...Object.keys(vault.contents.groups), ...Object.keys(vault.contents.gruposNoArmazem?.canais ?? {})]) {
    const lido = await vault.grupos!.ler(vault.contents, canal)
    if (lido) lidos[canal] = toBase64(lido.bytes)
  }
  return lidos
}

describe("the move of the groups into the store", () => {
  it("moves every group out of the JSON, byte for byte, and writes the vault as version 4", async () => {
    const { backend, inline } = await cofreAntigo(5)
    expect(versaoNoDisco(backend)).toBe(3)
    const vault = await abrir(backend)
    expect(await migrarGrupos(vault)).toEqual({ feito: "movidos", canais: 5 })
    expect(vault.contents.groups).toEqual({})
    expect(vault.contents.migracaoDosGrupos).toBeUndefined()
    expect(versaoNoDisco(backend)).toBe(4)
    expect(backend.registos.size).toBe(5)

    // Started again: the groups come from the records, and the vault JSON carries none.
    const reaberto = await abrir(backend.copia())
    expect(reaberto.contents.groups).toEqual({})
    expect(await gruposLidos(reaberto)).toEqual(inline)
    expect(new TextDecoder().decode(backend.bytes!)).not.toContain(Object.values(inline)[0]!.slice(0, 40))
  })

  it("a crash at any point of the move leaves every group readable, and the next start finishes it", async () => {
    // Each write of the move (copy, drop), cut at each step a killed process can stop at.
    for (const escrita of [1, 2]) {
      for (const corte of ["antes", "registos", "cofre"] as const) {
        const { backend, inline } = await cofreAntigo(4)
        const vault = await abrir(backend)
        let feitas = 0
        const escrever = backend.write.bind(backend)
        backend.write = async (bytes, lote) => {
          if (++feitas === escrita) backend.cortarEm = corte
          return escrever(bytes, lote)
        }
        await migrarGrupos(vault).catch(() => {})

        // The disk as the dead process left it, and the app started again.
        const disco = backend.copia()
        const depois = await abrir(disco)
        expect(await gruposLidos(depois), `write ${escrita}, cut ${corte}: readable before the restart's move`).toEqual(inline)
        await migrarGrupos(depois)
        expect(depois.contents.groups, `write ${escrita}, cut ${corte}`).toEqual({})
        expect(await gruposLidos(await abrir(disco.copia())), `write ${escrita}, cut ${corte}`).toEqual(inline)
        // Nothing left over: every record on disk is named by the vault.
        const nomeados = Object.entries(depois.contents.gruposNoArmazem!.canais).map(([canal, g]) => chaveDoRegisto(canal, g))
        await depois.update(() => {})
        expect([...disco.registos.keys()].sort(), `write ${escrita}, cut ${corte}`).toEqual(nomeados.sort())
      }
    }
  })

  it("a record that does not read back undoes the move, and the vault stays version 3 with its groups", async () => {
    const { backend, inline } = await cofreAntigo(3)
    const vault = await abrir(backend)
    const ler = backend.grupos.ler
    // The disk gives back other bytes for one record.
    ;(backend as { grupos: typeof backend.grupos }).grupos.ler = async (chave) => {
      const r = await ler(chave)
      if (r && chave.endsWith("!sala-1:s")) r[r.length - 1] ^= 1
      return r
    }
    const desfecho = await migrarGrupos(vault)
    expect(desfecho.feito).toBe("desfeita")
    expect(vault.contents.groups).toEqual(inline)
    expect(vault.contents.gruposNoArmazem).toBeUndefined()
    expect(versaoNoDisco(backend)).toBe(3)
    expect((await abrir(backend.copia())).contents.groups).toEqual(inline)
  })

  it("reverses for a rollback build: every group back inline, version 3, no records left", async () => {
    const { backend, inline } = await cofreAntigo(3)
    const vault = await abrir(backend)
    await migrarGrupos(vault)
    // One group changes after the move, as the session would change it.
    const novo = grupo(99)
    await vault.update((c) => vault.grupos!.guardar(c, "!sala-0:s", fromBase64(novo), FORMA_INTEIRA))

    const rollback = await abrir(backend)
    expect(await migrarGrupos(rollback, false)).toEqual({ feito: "devolvidos", canais: 3 })
    expect(versaoNoDisco(backend)).toBe(3)
    expect(backend.registos.size).toBe(0)
    const antigo = await abrir(backend.copia())
    expect(antigo.contents.groups).toEqual({ ...inline, "!sala-0:s": novo })
    expect(antigo.contents.gruposNoArmazem).toBeUndefined()
  })

  it("a version 4 vault is refused by a build that reads only 3, with the newer-version message", async () => {
    const { backend } = await cofreAntigo(1)
    await migrarGrupos(await abrir(backend))
    const texto = new TextDecoder().decode(backend.bytes!)
    expect(() => versaoLegivel(JSON.parse(texto.slice(texto.indexOf("{"))) as { version?: number }, 3)).toThrow(
      "this vault was written by a newer version of the app",
    )
  })
})

describe("a move whose copy cannot be written", () => {
  it("leaves memory on the inline groups alone, and the next start moves them", async () => {
    const { backend, inline } = await cofreAntigo(3)
    const vault = await abrir(backend)
    backend.cortarEm = "antes"
    expect((await migrarGrupos(vault)).feito).toBe("desfeita")
    expect(vault.contents.groups).toEqual(inline)
    expect(vault.contents.gruposNoArmazem).toBeUndefined()
    // This session writes on, inline, and the disk is still a version 3 vault.
    await vault.update((c) => {
      c.groups["!sala-0:s"] = grupo(77)
    })
    expect(versaoNoDisco(backend)).toBe(3)
    const depois = await abrir(backend.copia())
    expect((await migrarGrupos(depois)).feito).toBe("movidos")
    expect((await gruposLidos(depois))["!sala-0:s"]).toBe(grupo(77))
  })
})

describe("the group store's writes", () => {
  it("a group that changes is a new record, and the old one goes with the write that names the new", async () => {
    const { backend } = await cofreAntigo(1)
    const vault = await abrir(backend)
    await migrarGrupos(vault)
    const canal = "!sala-0:s"
    for (let i = 0; i < 3; i++) await vault.update((c) => vault.grupos!.guardar(c, canal, fromBase64(grupo(10 + i))))
    expect([...backend.registos.keys()]).toEqual([chaveDoRegisto(canal, vault.contents.gruposNoArmazem!.canais[canal]!)])
    expect(toBase64((await vault.grupos!.ler(vault.contents, canal))!.bytes)).toBe(grupo(12))
  })

  it("a failed vault write keeps the record in memory, and the next write carries it", async () => {
    const { backend } = await cofreAntigo(1)
    const vault = await abrir(backend)
    await migrarGrupos(vault)
    const canal = "!sala-0:s"
    backend.cortarEm = "antes"
    await expect(vault.update((c) => vault.grupos!.guardar(c, canal, fromBase64(grupo(50))))).rejects.toThrow()
    // Memory is ahead of the disk, on purpose (see `Vault.update`): the group reads from memory.
    expect(toBase64((await vault.grupos!.ler(vault.contents, canal))!.bytes)).toBe(grupo(50))
    await vault.update(() => {})
    expect(toBase64((await (await abrir(backend.copia())).grupos!.ler((await abrir(backend.copia())).contents, canal))!.bytes)).toBe(grupo(50))
  })

  it("a record under another name does not open", async () => {
    const { backend } = await cofreAntigo(2)
    const vault = await abrir(backend)
    await migrarGrupos(vault)
    const nomes = Object.entries(vault.contents.gruposNoArmazem!.canais).map(([canal, g]) => chaveDoRegisto(canal, g))
    backend.registos.set(nomes[0]!, backend.registos.get(nomes[1]!)!)
    const reaberto = await abrir(backend.copia())
    const canal = Object.keys(reaberto.contents.gruposNoArmazem!.canais)[0]!
    await expect(reaberto.grupos!.ler(reaberto.contents, canal)).rejects.toThrow()
  })

  it("forgetting a channel takes its record out with the next write", async () => {
    const { backend } = await cofreAntigo(2)
    const vault = await abrir(backend)
    await migrarGrupos(vault)
    await vault.update((c) => vault.grupos!.esquecer(c, "!sala-0:s"))
    expect(temGrupo(vault.contents, "!sala-0:s")).toBe(false)
    expect([...backend.registos.keys()].some((k) => k.endsWith("!sala-0:s"))).toBe(false)
    expect(backend.registos.size).toBe(1)
  })

  it("the account file keeps the version 3 shape, with every group inline", async () => {
    const { backend, inline } = await cofreAntigo(3)
    const vault = await abrir(backend)
    await migrarGrupos(vault)
    const ficheiro = await vault.exportVault()
    const json = JSON.parse(new TextDecoder().decode(ficheiro).slice(new TextDecoder().decode(ficheiro).indexOf("{"))) as {
      vault: { version: number }
    }
    expect(json.vault.version).toBe(3)
    // What is inside is what 1.3.40 reads: the groups inline, and nothing of the store.
    // (This vault has no identity, so the import keeps it as it is; with one, the
    // import asks for seats in these channels: `vault.importar-aparelho-novo.test.ts`.)
    const outro = new Vault(new CofreComGrupos())
    await outro.importVault(ficheiro, FRASE)
    await outro.unlock(FRASE)
    expect(outro.contents.groups).toEqual(inline)
    expect(outro.contents.gruposNoArmazem).toBeUndefined()
  })
})
