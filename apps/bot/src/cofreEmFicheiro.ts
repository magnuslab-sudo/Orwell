import type { VaultBackend } from "@enclave/client-core"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

/**
 * The bot's vault: one file, written whole and atomically (`.tmp` then
 * `rename`), readable by the owner only (0600). What is in it is encrypted with
 * the bot's password, like the vault of any client: the account keys, the
 * channels' group state and the history the bot received.
 */
export class CofreEmFicheiro implements VaultBackend {
  readonly supportsOsProtection = false
  readonly #caminho: string

  constructor(caminho: string) {
    this.#caminho = caminho
    mkdirSync(dirname(caminho), { recursive: true, mode: 0o700 })
  }

  async read(): Promise<Uint8Array | null> {
    if (!existsSync(this.#caminho)) return null
    return new Uint8Array(readFileSync(this.#caminho))
  }

  async write(bytes: Uint8Array): Promise<void> {
    const temporario = `${this.#caminho}.tmp`
    writeFileSync(temporario, bytes, { mode: 0o600 })
    renameSync(temporario, this.#caminho)
  }

  async clear(): Promise<void> {
    rmSync(this.#caminho, { force: true })
  }
}
