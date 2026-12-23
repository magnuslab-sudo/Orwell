/**
 * Reload-survival for the vault key, scoped to this tab (R1-23, 1.4.17).
 *
 * `sessionStorage` survives F5, which is the complaint this exists to fix. Until
 * 1.4.16 it held the Argon2id output as it was. A browser restores that storage
 * with a closed tab (reopen closed tab, session restore), and a tab the browser
 * discarded kept its copy after "Sign out" on another tab. Both opened the
 * account with no passphrase, and the key sat in the clear in the browser
 * profile beside the sealed vault.
 *
 * Now the storage holds the vault key WRAPPED by a key of this browser that
 * cannot be exported (`BrowserVaultBackend.tabKey`, in IndexedDB):
 *
 * - "Sign out" erases the wrapping key, so no copy in any tab opens anything;
 * - a page that goes away stamps a short validity on its record (`pagehide`), so
 *   a reload opens and a tab restored later asks for the passphrase. A page that
 *   comes back into view takes the stamp off.
 *
 * What is cached is never the passphrase. The honest caveat stands: a script
 * running in this origin can use the wrapping key, as it can read the unlocked
 * session out of memory.
 */

/** How long a record stays good after its page went away: a reload takes seconds. */
export const TAB_KEY_VALIDITY_MS = 60_000

/** The wrapping side, which lives with the vault backend. */
export interface TabKeyWrap {
  wrap: (key: Uint8Array) => Promise<{ iv: Uint8Array; wrapped: Uint8Array }>
  /** `null` when the wrapping key is gone or is another one. */
  unwrap: (iv: Uint8Array, wrapped: Uint8Array) => Promise<Uint8Array | null>
  /** Erase the wrapping key: every record of every tab stops opening. */
  erase: () => Promise<void>
}

interface TabKeyRecord {
  v: 2
  iv: string
  wrapped: string
  /** Set when the page went away: the record is good until then. */
  until?: number
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

function readRecord(name: string): TabKeyRecord | null {
  try {
    const stored = sessionStorage.getItem(name)
    if (!stored?.startsWith("{")) return null
    const record = JSON.parse(stored) as Partial<TabKeyRecord> | null
    if (!record || record.v !== 2 || typeof record.iv !== "string" || typeof record.wrapped !== "string") return null
    if (record.until !== undefined && typeof record.until !== "number") return null
    return record as TabKeyRecord
  } catch {
    return null
  }
}

/** Keep the open vault's key for a reload of this tab. Never throws: the cache is a convenience. */
export async function cacheTabKey(key: Uint8Array, name: string, wrap: TabKeyWrap | undefined): Promise<void> {
  if (!wrap) return
  try {
    const { iv, wrapped } = await wrap.wrap(key)
    const record: TabKeyRecord = { v: 2, iv: toBase64(iv), wrapped: toBase64(wrapped) }
    sessionStorage.setItem(name, JSON.stringify(record))
  } catch {
    // Storage full or blocked, or no Web Crypto: the gate asks for the passphrase.
  }
}

/**
 * The key this tab kept, or `null`. A record that no longer opens (past its
 * validity, or wrapped by a key that "Sign out" erased) is removed.
 *
 * A value from before 1.4.17 (the key in the clear) is read once: the caller
 * caches again at once, which wraps it. Refusing it would ask every open tab
 * for the passphrase at the update, and lock out a person who forgot it and
 * still had the account open.
 */
export async function readTabKey(name: string, wrap: TabKeyWrap | undefined, now: number = Date.now()): Promise<Uint8Array | null> {
  let stored: string | null
  try {
    // Blocked storage reads as "no key" (UX-11): the gate then asks for the passphrase.
    stored = sessionStorage.getItem(name)
  } catch {
    return null
  }
  if (!stored) return null
  if (!stored.startsWith("{")) {
    try {
      return fromBase64(stored)
    } catch {
      clearTabKey(name)
      return null
    }
  }
  const record = readRecord(name)
  const fresh = record !== null && (record.until === undefined || now <= record.until)
  const key = fresh && wrap ? await wrap.unwrap(fromBase64(record.iv), fromBase64(record.wrapped)).catch(() => null) : null
  if (!key) clearTabKey(name)
  return key
}

export function clearTabKey(name: string): void {
  try {
    sessionStorage.removeItem(name)
  } catch {
    // Without sessionStorage there is no key to erase.
  }
}

function eachRecord(prefix: string, change: (record: TabKeyRecord) => void): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const name = sessionStorage.key(i)
      if (name !== prefix && !name?.startsWith(`${prefix}:`)) continue
      const record = readRecord(name)
      if (!record) continue
      change(record)
      sessionStorage.setItem(name, JSON.stringify(record))
    }
  } catch {
    // Blocked storage: nothing was cached either.
  }
}

/** The page goes away: every record of this tab is good for a short time only. */
export function stampTabKeys(prefix: string, now: number = Date.now()): void {
  eachRecord(prefix, (record) => {
    record.until = now + TAB_KEY_VALIDITY_MS
  })
}

/** The page is back (back-forward cache, or an app switch on a phone): its records have no end again. */
export function unstampTabKeys(prefix: string): void {
  eachRecord(prefix, (record) => {
    delete record.until
  })
}

/** The tab keys of all accounts: this is what "Sign out" on another tab erases. */
export function clearAllTabKeys(prefix: string): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const name = sessionStorage.key(i)
      if (name === prefix || name?.startsWith(`${prefix}:`)) sessionStorage.removeItem(name)
    }
  } catch {
    // Without sessionStorage there is nothing to erase.
  }
}
