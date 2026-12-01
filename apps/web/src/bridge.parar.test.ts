import { describe, expect, it, vi } from "vitest"

/**
 * A tab that stopped being the owner, or became stale, stops writing.
 *
 * The order is what we lock here: disconnect (which saves the pending batch)
 * BEFORE sealing the vault, and only resolve after the last write finishes.
 * That resolution is what allows `posse-do-separador.ts` to release the latch.
 */

const registo: string[] = []
let terminarEscrita: () => void = () => {}
/** What the fake backend answers to `retomarPosse`, and what the fake session answers to `retomarEscrita`. */
const retoma = { posse: true, escrita: true }
/** The fake session's pause (A-046): `pode` says whether it has a live connection to keep. */
const pausa = { pode: false, ativa: false }

vi.mock("@enclave/client-core", async (original) => ({
  // The real module underneath: a new export of client-core that bridge.ts reads must not break every suite here.
  ...(await original<typeof import("@enclave/client-core")>()),
  Call: class {
    active = false
    on(): () => void {
      return () => {}
    }
    emit(): void {}
  },
  Session: class {
    on(): () => void {
      return () => {}
    }
    flush(): Promise<void> {
      registo.push("flush")
      return Promise.resolve()
    }
    disconnect(): void {
      registo.push("disconnect")
      pausa.ativa = false
    }
    // The core half: stops writing, seals the media store and disconnects (like the real one), unless paused.
    pararDeEscrever(): void {
      registo.push("selar-armazem")
      if (!pausa.ativa) this.disconnect()
    }
    pausar(): boolean {
      registo.push("pausar")
      pausa.ativa = pausa.pode
      return pausa.ativa
    }
    emPausa(): boolean {
      return pausa.ativa
    }
    sairDaPausa(): string {
      registo.push("sair-da-pausa")
      pausa.ativa = false
      return "nada"
    }
    drenarArmazem(): Promise<void> {
      registo.push("drenar-armazem")
      return Promise.resolve()
    }
    connect(): Promise<void> {
      registo.push("connect")
      return Promise.resolve()
    }
    retomarEscrita(): boolean {
      registo.push("retomar-escrita")
      return retoma.escrita
    }
    sincronizarAgora(): Promise<void> {
      return Promise.resolve()
    }
  },
  Vault: class {
    semFundo = false
    constructor() {
      cofres.push(this)
    }
  },
}))
/** Every vault the bridge creates, to read `semFundo`. */
const cofres: { semFundo: boolean }[] = []

vi.mock("@enclave/crypto", () => ({ kindOf: () => "application" }))
// The media store is born with the bridge; like the vault, without IndexedDB here.
vi.mock("./armazem-backend.js", () => ({ BrowserArmazemBackend: class {} }))
vi.mock("./vault-backend.js", () => ({
  BrowserVaultBackend: class {
    selar(): void {
      registo.push("selar")
    }
    retomarPosse(id: string): Promise<boolean> {
      registo.push(`retomar-posse:${id}`)
      return Promise.resolve(retoma.posse)
    }
    escritasAcabadas(): Promise<void> {
      registo.push("a-esperar-escritas")
      return new Promise<void>((resolve) => {
        terminarEscrita = () => {
          registo.push("escritas-acabadas")
          resolve()
        }
      })
    }
  },
}))

const { createBrowserBridge } = await import("./bridge.js")

describe("pararDeEscrever", () => {
  it("desliga, sela o cofre e o armazém, e só resolve quando a última escrita acaba", async () => {
    registo.length = 0
    const ponte = createBrowserBridge()
    let resolvido = false
    const parado = ponte.pararDeEscrever().then(() => {
      resolvido = true
    })
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    // The second `disconnect` is the one from `Session.pararDeEscrever`: it has nothing left to write.
    expect(registo).toEqual(["disconnect", "drenar-armazem", "selar", "selar-armazem", "disconnect", "a-esperar-escritas"])
    expect(resolvido).toBe(false)
    terminarEscrita()
    await parado
    expect(resolvido).toBe(true)
  })

  it("depois de parado não volta a ligar, nem grava ao sair da página", async () => {
    registo.length = 0
    const ponte = createBrowserBridge()
    const parado = ponte.pararDeEscrever()
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    terminarEscrita()
    await parado
    registo.length = 0

    await expect(ponte.session.connect()).rejects.toThrow("this tab no longer writes")
    window.dispatchEvent(new Event("pagehide"))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(registo).not.toContain("connect")
    expect(registo).not.toContain("flush")
  })

  it("sem gravar (posse perdida): sela ANTES de desligar, para o lote do disconnect ser recusado", async () => {
    registo.length = 0
    const ponte = createBrowserBridge()
    const parado = ponte.pararDeEscrever({ gravar: false })
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    // Without writing there is no wait for the store queue: the seal comes first, and the `disconnect` is the session's.
    expect(registo).toEqual(["selar", "selar-armazem", "disconnect", "a-esperar-escritas"])
    terminarEscrita()
    await parado
  })

  it("parar duas vezes desliga uma vez só", async () => {
    registo.length = 0
    const ponte = createBrowserBridge()
    const primeira = ponte.pararDeEscrever()
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    terminarEscrita()
    await primeira
    const depoisDaPrimeira = [...registo]
    const segunda = ponte.pararDeEscrever()
    terminarEscrita()
    await segunda
    // The second one only waits for the disk: it does not disconnect, drain or seal again.
    expect(registo.slice(depoisDaPrimeira.length)).toEqual(["a-esperar-escritas", "escritas-acabadas"])
  })
})

describe("hidden during a call (no suspend)", () => {
  it("after hide during a call, visible restores worker sealing", () => {
    createBrowserBridge()
    const cofre = cofres[cofres.length - 1]!
    // pagehide with a call open: the host keeps writing, and iOS may never send pageshow.
    window.dispatchEvent(new Event("pagehide"))
    expect(cofre.semFundo).toBe(true)
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
    document.dispatchEvent(new Event("visibilitychange"))
    expect(cofre.semFundo).toBe(false)
  })
})

describe("retomarEscrita (resumed from the back-forward cache)", () => {
  async function parada() {
    registo.length = 0
    const ponte = createBrowserBridge()
    const parado = ponte.pararDeEscrever()
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    terminarEscrita()
    await parado
    registo.length = 0
    return ponte
  }

  it("still the owner: the vault and the session write again, and it connects", async () => {
    retoma.posse = true
    retoma.escrita = true
    const ponte = await parada()
    expect(await ponte.retomarEscrita("a")).toBe(true)
    expect(registo).toEqual(["retomar-posse:a", "retomar-escrita", "connect"])
    // No longer stopped: connecting is allowed again.
    await expect(ponte.session.connect()).resolves.toEqual({ ok: true })
  })

  it("someone else owned the vault meanwhile: stays stopped, and does not connect", async () => {
    retoma.posse = false
    retoma.escrita = true
    const ponte = await parada()
    expect(await ponte.retomarEscrita("a")).toBe(false)
    expect(registo).toEqual(["retomar-posse:a"])
    await expect(ponte.session.connect()).rejects.toThrow("this tab no longer writes")
  })

  it("the media store cannot resume: seals the vault again and stays stopped", async () => {
    retoma.posse = true
    retoma.escrita = false
    const ponte = await parada()
    expect(await ponte.retomarEscrita("a")).toBe(false)
    expect(registo).toEqual(["retomar-posse:a", "retomar-escrita", "selar"])
    await expect(ponte.session.connect()).rejects.toThrow("this tab no longer writes")
  })

  it("a bridge that never stopped has nothing to resume", async () => {
    registo.length = 0
    const ponte = createBrowserBridge()
    expect(await ponte.retomarEscrita("a")).toBe(true)
    expect(registo).toEqual([])
  })
})

describe("retomarEscrita overtaken by a new stop", () => {
  it("the page hides again while the record is read: stays stopped, sealed, and does not connect", async () => {
    retoma.posse = true
    retoma.escrita = true
    registo.length = 0
    const ponte = createBrowserBridge()
    const parado = ponte.pararDeEscrever()
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    terminarEscrita()
    await parado
    registo.length = 0
    const retoma1 = ponte.retomarEscrita("a")
    // Hidden again before the record answers.
    const outra = ponte.pararDeEscrever()
    terminarEscrita()
    await outra
    expect(await retoma1).toBe(false)
    expect(registo).not.toContain("connect")
    expect(registo).not.toContain("retomar-escrita")
    await expect(ponte.session.connect()).rejects.toThrow("this tab no longer writes")
  })
})

/*
  A-093. The interface treated a suspended page (every iOS screen lock) as a dead
  tab: waiting messages turned failed, with the "this tab no longer connects"
  toast. The bridge now says why the writer stopped.
*/
describe("suspended or stopped for good", () => {
  async function parar(ponte: ReturnType<typeof createBrowserBridge>, modo: { gravar: boolean; suspender?: boolean }) {
    const parado = ponte.pararDeEscrever(modo)
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    terminarEscrita()
    await parado
  }

  it("a suspend is not a stop for good, and the resume clears it", async () => {
    retoma.posse = true
    retoma.escrita = true
    registo.length = 0
    const ponte = createBrowserBridge()
    expect(ponte.session.suspensa?.()).toBe(false)
    await parar(ponte, { gravar: true, suspender: true })
    expect(ponte.session.escreve?.()).toBe(false)
    expect(ponte.session.suspensa?.()).toBe(true)
    expect(await ponte.retomarEscrita("a")).toBe(true)
    expect(ponte.session.suspensa?.()).toBe(false)
  })

  it("a stop for good is not a suspend, even after one", async () => {
    registo.length = 0
    const ponte = createBrowserBridge()
    await parar(ponte, { gravar: true })
    expect(ponte.session.suspensa?.()).toBe(false)
    registo.length = 0
    const outra = createBrowserBridge()
    await parar(outra, { gravar: true, suspender: true })
    // The vault went to another tab while suspended: stopped for good now.
    const deVez = outra.pararDeEscrever({ gravar: false })
    expect(outra.session.suspensa?.()).toBe(false)
    terminarEscrita()
    await deVez
  })
})

/*
  A-046. Every suspend (each iOS screen lock) closed the socket, and the return
  ran the whole connection again. A suspend with a live connection now pauses it.
*/
describe("a suspend pauses the connection (A-046)", () => {
  async function parar(ponte: ReturnType<typeof createBrowserBridge>, modo: { gravar: boolean; suspender?: boolean }) {
    const parado = ponte.pararDeEscrever(modo)
    await vi.waitFor(() => expect(registo).toContain("a-esperar-escritas"))
    terminarEscrita()
    await parado
  }

  it("with a live connection: pauses instead of disconnecting, still drains and seals, and the resume leaves the pause with no connect", async () => {
    retoma.posse = true
    retoma.escrita = true
    pausa.pode = true
    try {
      registo.length = 0
      const ponte = createBrowserBridge()
      await parar(ponte, { gravar: true, suspender: true })
      expect(registo).toEqual(["pausar", "drenar-armazem", "selar", "selar-armazem", "a-esperar-escritas", "escritas-acabadas"])
      registo.length = 0
      expect(await ponte.retomarEscrita("a")).toBe(true)
      expect(registo).toEqual(["retomar-posse:a", "retomar-escrita", "sair-da-pausa"])
    } finally {
      pausa.pode = false
      pausa.ativa = false
    }
  })

  it("a stop for good after a paused suspend closes the paused socket", async () => {
    pausa.pode = true
    try {
      registo.length = 0
      const ponte = createBrowserBridge()
      await parar(ponte, { gravar: true, suspender: true })
      registo.length = 0
      const deVez = ponte.pararDeEscrever({ gravar: true })
      terminarEscrita()
      await deVez
      expect(registo).toContain("disconnect")
      expect(pausa.ativa).toBe(false)
    } finally {
      pausa.pode = false
      pausa.ativa = false
    }
  })

  it("with no live connection: disconnects as before, and the resume connects", async () => {
    retoma.posse = true
    retoma.escrita = true
    registo.length = 0
    const ponte = createBrowserBridge()
    await parar(ponte, { gravar: true, suspender: true })
    expect(registo.slice(0, 3)).toEqual(["pausar", "disconnect", "drenar-armazem"])
    registo.length = 0
    expect(await ponte.retomarEscrita("a")).toBe(true)
    expect(registo).toEqual(["retomar-posse:a", "retomar-escrita", "connect"])
  })
})
