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
 *   comes back into view takes off the stamp it put, and no other (A-4, 1.4.20);
 * - a page that ends without `pagehide` (a crash, a tab the system killed) leaves the
 *   last time it was alive, and its record is good for some hours after it.
 *
 * What is cached is never the passphrase. The honest caveat stands: a script
 * running in this origin can use the wrapping key, as it can read the unlocked
 * session out of memory.
 */

/** How long a record stays good after its page went away: a reload takes seconds. */
export const TAB_KEY_VALIDITY_MS = 60_000

/** How long a record without an end stays good after its page was last alive: the same day, never days later. */
export const TAB_KEY_ALIVE_MS = 12 * 60 * 60_000
/** How often a live page says so. */
export const TAB_KEY_BEAT_MS = 60_000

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
  /** The last time a page was alive with this record. Absent in a record from before 1.4.20. */
  seen?: number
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
    if (record.seen !== undefined && typeof record.seen !== "number") return null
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
    const record: TabKeyRecord = { v: 2, iv: toBase64(iv), wrapped: toBase64(wrapped), seen: Date.now() }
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
  const fresh = record !== null && now <= (record.until ?? (record.seen === undefined ? Infinity : record.seen + TAB_KEY_ALIVE_MS))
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

/** `change` answers `true` when it changed the record. */
function eachRecord(prefix: string, change: (record: TabKeyRecord, name: string) => boolean): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const name = sessionStorage.key(i)
      if (name !== prefix && !name?.startsWith(`${prefix}:`)) continue
      const record = readRecord(name)
      if (!record) continue
      if (change(record, name as string)) sessionStorage.setItem(name as string, JSON.stringify(record))
    }
  } catch {
    // Blocked storage: nothing was cached either.
  }
}

/** The stamps one page put, by record name. Each page keeps its own, in memory: it dies with the page. */
export type OwnStamps = Map<string, number>

/**
 * The page goes away: every record of this tab is good for a short time only.
 * A record that already has an end keeps it: a page that never opened the vault
 * does not give more time to what an earlier page left.
 */
export function stampTabKeys(prefix: string, own: OwnStamps, now: number = Date.now()): void {
  eachRecord(prefix, (record, name) => {
    if (record.until !== undefined) return false
    record.until = now + TAB_KEY_VALIDITY_MS
    own.set(name, record.until)
    return true
  })
}

/**
 * The page is back (back-forward cache, or an app switch on a phone): its
 * records have no end again. Only the stamps THIS page put. `pageshow` also
 * comes on every ordinary load, and there the stamp is from the page before: it
 * is what says whether the key is still good, and Firefox gave the event before
 * the key was read (A-4). The rule does not depend on the order of the events.
 */
export function unstampTabKeys(prefix: string, own: OwnStamps): void {
  eachRecord(prefix, (record, name) => {
    if (record.until === undefined || own.get(name) !== record.until) return false
    delete record.until
    return true
  })
  own.clear()
}

/**
 * This page is alive, with the account of the record `name` open. A page at the gate never
 * says it: that would give more time to what an earlier page left. A record with an end is left alone.
 */
export function beatTabKey(name: string, now: number = Date.now()): void {
  eachRecord(name, (record, found) => {
    if (record.until !== undefined || found !== name) return false
    record.seen = now
    return true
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
