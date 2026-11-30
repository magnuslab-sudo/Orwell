import { describe, expect, it } from "vitest"
import { definirLingua, translateError } from "@enclave/ui"
import { browserStorageBlocked, STORAGE_BLOCKED, erroDaFicha } from "./storage-check.js"

/**
 * UX-11: a browser that blocks site storage threw a native error at unlock or
 * at "switch account" (Error 901 at the gate). The app cannot work without
 * storage, so it says so once, at start, with its own code.
 */
function blockedStore(): Storage {
  return {
    get length(): number {
      throw new DOMException("The operation is insecure.", "SecurityError")
    },
    getItem: () => {
      throw new DOMException("The operation is insecure.", "SecurityError")
    },
    setItem: () => {
      throw new DOMException("The operation is insecure.", "SecurityError")
    },
    removeItem: () => {
      throw new DOMException("The operation is insecure.", "SecurityError")
    },
    key: () => null,
    clear: () => {},
  } as unknown as Storage
}

function windowWith(parts: { local?: () => Storage; session?: () => Storage; indexedDB?: unknown }): typeof globalThis {
  const fake = {} as Record<string, unknown>
  Object.defineProperty(fake, "localStorage", { get: parts.local ?? (() => localStorage) })
  Object.defineProperty(fake, "sessionStorage", { get: parts.session ?? (() => sessionStorage) })
  fake["indexedDB"] = "indexedDB" in parts ? parts.indexedDB : {}
  return fake as unknown as typeof globalThis
}

describe("browserStorageBlocked (UX-11)", () => {
  it("is false in a browser with storage", () => {
    expect(browserStorageBlocked(windowWith({}))).toBe(false)
  })

  it("is true when reading localStorage itself throws", () => {
    const local = (): Storage => {
      throw new DOMException("The operation is insecure.", "SecurityError")
    }
    expect(browserStorageBlocked(windowWith({ local }))).toBe(true)
  })

  it("is true when sessionStorage refuses a write", () => {
    expect(browserStorageBlocked(windowWith({ session: blockedStore }))).toBe(true)
  })

  it("is true without IndexedDB", () => {
    expect(browserStorageBlocked(windowWith({ indexedDB: undefined }))).toBe(true)
  })

  it("has its own error code and a sentence in both languages", () => {
    definirLingua("en")
    expect(translateError(STORAGE_BLOCKED)).toBe(
      "Error 144\nThis browser blocks site storage. Allow storage for this site, or use another browser.",
    )
    definirLingua("pt")
    expect(translateError(STORAGE_BLOCKED)).toBe(
      "Erro 144\nEste browser bloqueia o armazenamento do site. Permite o armazenamento para este site, ou usa outro browser.",
    )
  })
})

describe("why the ownership record failed (A-047)", () => {
  it("a full device names the space (106); a storage failure has its code (114); anything else has none", () => {
    expect(erroDaFicha(new DOMException("full", "QuotaExceededError"))).toBe("vault storage is full")
    expect(erroDaFicha(new Error("local storage failed"))).toBe("local storage failed")
    expect(erroDaFicha(new Error("something else"))).toBeNull()
    expect(erroDaFicha(undefined)).toBeNull()
  })
})
