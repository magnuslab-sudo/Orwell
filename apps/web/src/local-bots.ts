import { LocalBotsManager, localBotsPort, seatFromPerson, type LocalBotRecord, type LocalBotsPort } from "@enclave/official-bots"
import { Session, Vault, type VaultBackend } from "@enclave/client-core"
import { derivarNoWorker } from "./kdf.js"

/**
 * The official bots that run in this page ("Run on this device", 12/2026).
 *
 * Each bot's own vault is a record in an IndexedDB database of its own
 * (`orwell-local-bots`), encrypted with the bot's password. The password and
 * the bot's configuration live in the person's vault (`localBots`), so the
 * bot's keys are as safe as the person's and never leave this browser. Only
 * the tab that owns the person's vault runs bots (`canRun`).
 */

const DATABASE = "orwell-local-bots"
const STORE = "vaults"

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("local storage failed"))
  })
}

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      const request = act(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error ?? new Error("local storage failed"))
      transaction.onabort = () => reject(transaction.error ?? new Error("local storage failed"))
    })
  } finally {
    database.close()
  }
}

/** One bot's vault: one IndexedDB record, written whole. */
export class LocalBotVaultBackend implements VaultBackend {
  readonly supportsOsProtection = false
  readonly #key: string
  constructor(id: string) {
    this.#key = `bot:${id}`
  }
  async read(): Promise<Uint8Array | null> {
    const value = await run("readonly", (store) => store.get(this.#key) as IDBRequest<Uint8Array | undefined>)
    return value ? new Uint8Array(value) : null
  }
  async write(bytes: Uint8Array): Promise<void> {
    await run("readwrite", (store) => store.put(bytes.slice(), this.#key))
  }
  async clear(): Promise<void> {
    await run("readwrite", (store) => store.delete(this.#key))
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

export function localBotsOfThePage(vault: Vault, session: Session, appVersion: string, canRun: () => boolean): { manager: LocalBotsManager; port: LocalBotsPort } {
  const manager = new LocalBotsManager({
    readRecords: () => (vault.unlocked ? ((vault.contents.localBots ?? []) as LocalBotRecord[]) : []),
    writeRecords: (records) => vault.update((contents) => void (contents.localBots = records)),
    vaultBackend: (id) => new LocalBotVaultBackend(id),
    deleteVault: (id) => new LocalBotVaultBackend(id).clear(),
    // The key derivation runs in a Worker, as for the person's vault: the page never freezes.
    newVault: (backend) => new Vault(backend, derivarNoWorker),
    newSession: (botVault) => new Session(botVault, { versaoDaApp: appVersion }),
    server: () => vault.contents.homeserver,
    offIds: () => (vault.unlocked ? readOffIds(session) : []),
    setOffIds: (ids) => session.definirPreferencia(OFF_PREFERENCE, JSON.stringify(ids)),
    // The person's session seats the bot at once (12/2026): no link, no wait for a member.
    seat: seatFromPerson(session),
  })
  // A page reaches only its own server (CSP `connect-src`), and most sites send no CORS headers.
  return { manager, port: localBotsPort(manager, canRun, { network: false }) }
}
