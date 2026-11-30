/**
 * Does this browser block site storage? (UX-11)
 *
 * The app keeps the account in IndexedDB, the tab key in `sessionStorage` and
 * the list of accounts in `localStorage`. A browser that blocks site storage
 * (a setting, a private mode, an embedded view) throws a native error at the
 * first read, and that error reached the gate as Error 901. The app cannot work
 * without storage, so `main.tsx` asks once at start and shows this error with
 * its own code instead.
 */

/** The error key, with its code in `codigosDeErro.ts`. */
export const STORAGE_BLOCKED = "this browser blocks storage"

const PROBE = "orwell.storage-probe"

function storeWorks(read: () => Storage): boolean {
  try {
    const store = read()
    store.setItem(PROBE, "1")
    store.removeItem(PROBE)
    return true
  } catch {
    return false
  }
}

export function browserStorageBlocked(win: typeof globalThis = globalThis): boolean {
  if (!storeWorks(() => win.localStorage)) return true
  if (!storeWorks(() => win.sessionStorage)) return true
  try {
    return typeof win.indexedDB === "undefined" || win.indexedDB === null
  } catch {
    return true
  }
}

/**
 * The error key for an ownership record that could not be written (A-047), or
 * null for the generic start line. A full device or origin is the common
 * cause on a phone, and the person must see that it is about space (106).
 */
export function erroDaFicha(erro: unknown): "vault storage is full" | "local storage failed" | null {
  if (erro instanceof DOMException && erro.name === "QuotaExceededError") return "vault storage is full"
  if (erro instanceof Error && erro.message === "local storage failed") return "local storage failed"
  return null
}
