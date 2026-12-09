import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * iOS push (1.4.10): an iPhone app on the Home Screen sent to the background.
 *
 * iOS suspends a hidden web app within seconds, and WebKit keeps its socket:
 * the server saw a live connection and held the push back ("the socket brings
 * it"). The 1.4.8 fix said "away" only from `pagehide` with `persisted`, and
 * iOS does not always send that event when the person goes to the Home Screen
 * or to another app. `visibilitychange` always comes. So on iOS the bridge says
 * the page sleeps when it is hidden, and is awake when it is visible again.
 *
 * Not with a call open: the call keeps the page alive and shows its own ring.
 * Not on other systems: a hidden desktop tab still runs and shows its own
 * notice; Chrome's `freeze` covers Android (`bridge.push-away.test.ts`).
 */

const ausencias: boolean[] = []
const chamadas: { channel: string | null }[] = []

vi.mock("@enclave/client-core", async (original) => ({
  ...(await original<typeof import("@enclave/client-core")>()),
  Call: class {
    channel: string | null = null
    constructor() {
      chamadas.push(this)
    }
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
    // Back in view the bridge reconciles: not what this file measures.
    async sincronizarAgora(): Promise<void> {}
  },
  Vault: class {},
}))

vi.mock("@enclave/crypto", () => ({ kindOf: () => "application" }))
vi.mock("./armazem-backend.js", () => ({ BrowserArmazemBackend: class {} }))
vi.mock("./vault-backend.js", () => ({ BrowserVaultBackend: class {} }))

const { createBrowserBridge } = await import("./bridge.js")

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"

let visibilidade: DocumentVisibilityState = "visible"
Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibilidade })

function mostrar(estado: DocumentVisibilityState): void {
  visibilidade = estado
  document.dispatchEvent(new Event("visibilitychange"))
}

/** jsdom has no `maxTouchPoints`: the iPhone is told apart by its agent alone. */
function comoAparelho(agente: string): void {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agente)
}

afterEach(() => {
  vi.restoreAllMocks()
  ausencias.length = 0
  visibilidade = "visible"
})

describe("the browser bridge on an iPhone when the app goes to the background", () => {
  it("with a call open, says nothing: the call keeps the page alive", () => {
    comoAparelho(IPHONE)
    createBrowserBridge()
    const chamada = chamadas.at(-1)
    expect(chamada).toBeDefined()
    chamada!.channel = "!dm:casa.pt"
    ausencias.length = 0
    mostrar("hidden")
    expect(ausencias).toEqual([])
    // Left in the call: every bridge of this file listens to the same document.
  })

  it("says the page sleeps when hidden, and is awake when visible again", () => {
    comoAparelho(IPHONE)
    createBrowserBridge()
    ausencias.length = 0
    mostrar("hidden")
    expect(ausencias).toEqual([true])
    ausencias.length = 0
    mostrar("visible")
    // Awake from this bridge, and from the one still in its call (a repeat the core drops).
    expect(ausencias.length).toBeGreaterThan(0)
    expect(ausencias.every((away) => away === false)).toBe(true)
  })

  it("on a Mac, a hidden tab says nothing: it still runs and shows its own notice", () => {
    comoAparelho(MAC)
    createBrowserBridge()
    ausencias.length = 0
    mostrar("hidden")
    mostrar("visible")
    expect(ausencias).toEqual([])
  })
})
