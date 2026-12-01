import type { LoteDeGrupos, RegistosDeGrupos } from "../src/grupos/armazemDeGrupos.js"
import type { VaultBackend } from "../src/vault.js"

/**
 * An in-memory vault backend WITH group records, for tests (1.3.41).
 *
 * `write(bytes, lote)` behaves like the desktop: records first, then the vault,
 * then the deletions, and a test can cut it at any of those points
 * (`cortarEm`), as a killed process would. `copia()` is the disk as it is: a
 * new `Vault` over it is the app started again.
 */
export class CofreComGrupos implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly registos = new Map<string, Uint8Array>()
  escritas = 0
  readonly supportsOsProtection = false
  /** Cut the NEXT write after this step, and throw as a killed process would leave it. */
  cortarEm: "antes" | "registos" | "cofre" | null = null

  readonly grupos: RegistosDeGrupos = {
    listar: async () => [...this.registos.keys()],
    ler: async (chave) => this.registos.get(chave)?.slice() ?? null,
  }

  async read(): Promise<Uint8Array | null> {
    return this.bytes
  }

  async write(bytes: Uint8Array, lote?: LoteDeGrupos): Promise<void> {
    const corte = this.cortarEm
    this.cortarEm = null
    if (corte === "antes") throw new Error("killed before the write")
    for (const [nome, registo] of lote?.gravar ?? []) this.registos.set(nome, registo.slice())
    if (corte === "registos") throw new Error("killed after the records")
    this.bytes = bytes.slice()
    this.escritas++
    if (corte === "cofre") throw new Error("killed after the vault")
    for (const nome of lote?.apagar ?? []) this.registos.delete(nome)
  }

  async clear(): Promise<void> {
    this.bytes = null
    this.registos.clear()
  }

  /** The disk as it is now, as another backend: the app started again on it. */
  copia(): CofreComGrupos {
    const outra = new CofreComGrupos()
    outra.bytes = this.bytes?.slice() ?? null
    for (const [nome, registo] of this.registos) outra.registos.set(nome, registo.slice())
    return outra
  }
}
