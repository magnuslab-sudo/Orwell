import { describe, expect, it } from "vitest"
import { fromBase64, toBase64 } from "@enclave/protocol"
import { CofreComGrupos } from "../../testes/cofreComGrupos.js"
import { Vault, versaoLegivel } from "../vault.js"
import { chaveDoRegisto, FORMA_INTEIRA, nomeDoRegisto, temGrupo, type GruposNoArmazem } from "./armazemDeGrupos.js"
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
  it("moves every group out of the JSON, byte for byte, and writes the vault as version 5 (opaque names)", async () => {
    const { backend, inline } = await cofreAntigo(5)
    expect(versaoNoDisco(backend)).toBe(3)
    const vault = await abrir(backend)
    expect(await migrarGrupos(vault)).toEqual({ feito: "movidos", canais: 5 })
    expect(vault.contents.groups).toEqual({})
    expect(vault.contents.migracaoDosGrupos).toBeUndefined()
    expect(versaoNoDisco(backend)).toBe(5)
    expect(backend.registos.size).toBe(5)
    // No record name on disk says which channel it holds.
    for (const nome of backend.registos.keys()) expect(nome).not.toContain("sala")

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
        const g = depois.contents.gruposNoArmazem!
        const nomeados = Object.entries(g.canais).map(([canal, n]) => nomeDoRegisto(g, canal, n))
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
      const g = vault.contents.gruposNoArmazem
      if (r && g && chave === nomeDoRegisto(g, "!sala-1:s", g.canais["!sala-1:s"] ?? -1)) r[r.length - 1] ^= 1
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

  it("a version 5 vault is refused by a build that reads only 3 or 4, with the newer-version message", async () => {
    const { backend } = await cofreAntigo(1)
    await migrarGrupos(await abrir(backend))
    const texto = new TextDecoder().decode(backend.bytes!)
    for (const ate of [3, 4]) {
      expect(() => versaoLegivel(JSON.parse(texto.slice(texto.indexOf("{"))) as { version?: number }, ate)).toThrow(
        "this vault was written by a newer version of the app",
      )
    }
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
    const g = vault.contents.gruposNoArmazem!
    expect([...backend.registos.keys()]).toEqual([nomeDoRegisto(g, canal, g.canais[canal]!)])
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
    const grupos = vault.contents.gruposNoArmazem!
    const nomes = Object.entries(grupos.canais).map(([canal, g]) => nomeDoRegisto(grupos, canal, g))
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

/**
 * Opaque record names (1.3.43: everything on disk is encrypted, names included). A 1.3.41 vault
 * named its records `<generation>.<channel>`: on the desktop the channel address
 * was a file name. The move to opaque names runs once, at unlock.
 */
describe("opaque record names", () => {
  /** A vault as 1.3.41 left it: groups in the store under the old names, version 4. */
  async function cofreDe1341(canais: number): Promise<{ backend: CofreComGrupos; inline: Record<string, string> }> {
    const { backend, inline } = await cofreAntigo(canais)
    const vault = await abrir(backend)
    // The 1.3.41 store: same key and generations, the old names.
    await vault.update((c) => {
      const grupos: GruposNoArmazem = { chave: toBase64(crypto.getRandomValues(new Uint8Array(32))), canais: {} }
      c.gruposNoArmazem = grupos
      for (const [canal, blob] of Object.entries(inline)) vault.grupos!.guardar(c, canal, fromBase64(blob), FORMA_INTEIRA)
    })
    expect([...backend.registos.keys()].every((nome) => nome.includes("!sala-"))).toBe(true)
    expect(versaoNoDisco(backend)).toBe(4)
    return { backend, inline }
  }

  it("a 1.3.41 vault: the records get opaque names, the groups read the same, the old names leave, version 5", async () => {
    const { backend, inline } = await cofreDe1341(4)
    const vault = await abrir(backend)
    expect(await migrarGrupos(vault)).toEqual({ feito: "opacos", canais: 4 })
    expect(vault.contents.gruposNoArmazem?.opacos).toBe(true)
    expect(await gruposLidos(vault)).toEqual(inline)
    await vault.update(() => {})
    expect(backend.registos.size).toBe(4)
    for (const nome of backend.registos.keys()) {
      expect(nome).toMatch(/^[A-Za-z0-9_-]{32}$/)
      expect(nome).not.toContain("sala")
    }
    expect(versaoNoDisco(backend)).toBe(5)
    const reaberto = await abrir(backend.copia())
    expect(await migrarGrupos(reaberto)).toEqual({ feito: "nada" })
    expect(await gruposLidos(reaberto)).toEqual(inline)
  })

  it("a crash at any point of the rename leaves every group readable, and the next start finishes it", async () => {
    for (const corte of ["antes", "registos", "cofre"] as const) {
      const { backend, inline } = await cofreDe1341(3)
      const vault = await abrir(backend)
      backend.cortarEm = corte
      await migrarGrupos(vault).catch(() => {})
      const disco = backend.copia()
      const depois = await abrir(disco)
      expect(await gruposLidos(depois), `cut ${corte}: readable as the dead process left it`).toEqual(inline)
      await migrarGrupos(depois)
      expect(depois.contents.gruposNoArmazem?.opacos, `cut ${corte}`).toBe(true)
      await depois.update(() => {})
      expect(await gruposLidos(await abrir(disco.copia())), `cut ${corte}`).toEqual(inline)
      expect([...disco.registos.keys()].some((nome) => nome.includes("sala")), `cut ${corte}`).toBe(false)
    }
  })

  it("a new record that does not read back keeps the old names and the old records", async () => {
    const { backend, inline } = await cofreDe1341(3)
    const vault = await abrir(backend)
    const ler = backend.grupos.ler
    ;(backend as { grupos: typeof backend.grupos }).grupos.ler = async (chave) => {
      const r = await ler(chave)
      // Only the opaque copies come back wrong.
      if (r && !chave.includes("sala")) r[r.length - 1] ^= 1
      return r
    }
    expect((await migrarGrupos(vault)).feito).toBe("desfeita")
    ;(backend as { grupos: typeof backend.grupos }).grupos.ler = ler
    expect(vault.contents.gruposNoArmazem?.opacos).toBeUndefined()
    expect(versaoNoDisco(backend)).toBe(4)
    expect(await gruposLidos(await abrir(backend.copia()))).toEqual(inline)
  })

  it("the old name is the one 1.3.41 wrote", () => {
    expect(chaveDoRegisto("!a:s", 3)).toBe("3.!a:s")
    const opaco = { chave: toBase64(new Uint8Array(32).fill(7)), opacos: true as const }
    expect(nomeDoRegisto(opaco, "!a:s", 3)).toBe(nomeDoRegisto(opaco, "!a:s", 3))
    expect(nomeDoRegisto(opaco, "!a:s", 3)).not.toBe(nomeDoRegisto(opaco, "!a:s", 4))
    expect(nomeDoRegisto(opaco, "!a:s", 3)).not.toBe(nomeDoRegisto({ ...opaco, chave: toBase64(new Uint8Array(32).fill(8)) }, "!a:s", 3))
  })
})
