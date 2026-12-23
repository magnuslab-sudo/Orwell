import { LocalBotsManager, localBotsPort, seatFromPerson, type LocalBotRecord, type LocalBotsPort } from "@enclave/official-bots"
import { Session, Vault, type VaultBackend } from "@enclave/client-core"
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { escreverInteiro } from "./vault-backend.js"
import { join } from "node:path"

/**
 * The official bots that run in the desktop app ("Run on this device", 12/2026),
 * in the main process: the renderer never holds a bot's key, as it never holds
 * the person's.
 *
 * Each bot's own vault is one file in this account's `local-bots` folder,
 * 0600, encrypted with the bot's password. The password and the bot's
 * configuration live in the person's vault (`localBots`). One main process, so
 * the multi-tab rule is only "the person's vault is open".
 */
class LocalBotVaultFile implements VaultBackend {
  readonly supportsOsProtection = false
  readonly #path: string
  constructor(folder: string, id: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.#path = join(folder, `${id.replace(/[^A-Za-z0-9-]/g, "")}.orwv`)
  }
  async read(): Promise<Uint8Array | null> {
    return existsSync(this.#path) ? new Uint8Array(readFileSync(this.#path)) : null
  }
  async write(bytes: Uint8Array): Promise<void> {
    // Synced before it takes its name, like the account's vault (1.4.17).
    escreverInteiro(this.#path, bytes)
  }
  async clear(): Promise<void> {
    rmSync(this.#path, { force: true })
  }
}

/** The account preference that keeps the bots switched off (ids, as JSON): end-to-end encrypted, on every device. */
const OFF_PREFERENCE = "bots.off"

function readOffIds(session: Session): string[] {
  try {
    const value: unknown = JSON.parse(session.preferencias()[OFF_PREFERENCE] ?? "[]")
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export function localBotsOfTheMainProcess(vault: Vault, session: Session, appVersion: string, folder: () => string): { manager: LocalBotsManager; port: LocalBotsPort } {
  const manager = new LocalBotsManager({
    readRecords: () => (vault.unlocked ? ((vault.contents.localBots ?? []) as LocalBotRecord[]) : []),
    writeRecords: (records) => vault.update((contents) => void (contents.localBots = records)),
    // The folder of the account open now: "Switch account" changes it without a restart.
    vaultBackend: (id) => new LocalBotVaultFile(folder(), id),
    deleteVault: (id) => new LocalBotVaultFile(folder(), id).clear(),
    newVault: (backend) => new Vault(backend),
    newSession: (botVault) => new Session(botVault, { versaoDaApp: appVersion }),
    server: () => vault.contents.homeserver,
    offIds: () => (vault.unlocked ? readOffIds(session) : []),
    setOffIds: (ids) => session.definirPreferencia(OFF_PREFERENCE, JSON.stringify(ids)),
    // The person's session seats the bot at once (12/2026): no link, no wait for a member.
    seat: seatFromPerson(session),
  })
  return { manager, port: localBotsPort(manager, () => vault.unlocked) }
}
