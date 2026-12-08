import { describe, expect, it, vi } from "vitest"

/**
 * Chrome freezes a hidden tab and keeps its socket: the browser answers the
 * server's control pings by itself. The bridge tells the core when the page
 * freezes and resumes, so the server sends the push that the frozen page
 * cannot show (1.4.8). The core decides whether a frame goes out: see
 * `packages/client-core/src/session.push.rede.test.ts`.
 */

const ausencias: boolean[] = []

vi.mock("@enclave/client-core", async (original) => ({
  // The real module underneath: a new export of client-core that bridge.ts reads must not break every suite here.
  ...(await original<typeof import("@enclave/client-core")>()),
  Call: class {
    on(): () => void {
      return () => {}
    }
    emit(): void {}
  },
  Session: class {
    on(): () => void {
      return () => {}
    }
    setPushAway(away: boolean): void {
      ausencias.push(away)
    }
  },
  Vault: class {},
}))

vi.mock("@enclave/crypto", () => ({ kindOf: () => "application" }))
vi.mock("./armazem-backend.js", () => ({ BrowserArmazemBackend: class {} }))
vi.mock("./vault-backend.js", () => ({ BrowserVaultBackend: class {} }))

const { createBrowserBridge } = await import("./bridge.js")

describe("the browser bridge when Chrome freezes the page", () => {
  it("says the page sleeps on freeze and is awake on resume", () => {
    createBrowserBridge()
    expect(ausencias).toEqual([])
    document.dispatchEvent(new Event("freeze"))
    expect(ausencias).toEqual([true])
    document.dispatchEvent(new Event("resume"))
    expect(ausencias).toEqual([true, false])
  })
})
