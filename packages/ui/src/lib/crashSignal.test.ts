import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { marcarArranque, noteVaultFileSize, resetStartupProgress, setRetainedLiveSource } from "@enclave/client-core"
import type { CorpoDoBug } from "@enclave/protocol"
import { CorpoDoBug as EsquemaDoBug } from "@enclave/protocol"
import type { EnclaveBridge } from "../bridge.js"
import { clearDiagnostics, recordDiagnostic } from "./diagnostics.js"
import {
  ENGINE_PHRASES,
  SIGNAL_HEADING,
  crashSignalOn,
  failedReadsFromLog,
  forgetCrashSignal,
  lastSignalSent,
  noteStart,
  recordScreenCrash,
  captureBeforeReconnect,
  pageProfileCounts,
  platformOf,
  refreshExitMark,
  readSessionProfileStats,
  sanitizeProfileCounts,
  sendCrashSignal,
  setCounterSource,
  setCrashSignalOn,
  setExitPhase,
  setHostKind,
  setProfileStatsSource,
  simulateNextStart,
  startExitMark,
  type CrashSignal,
} from "./crashSignal.js"
import { forgetReloads, pageControl, reloadPage } from "./reloadPage.js"
import { VERSAO_DA_APP } from "./versao.js"

/** The shape of the client core's `Session.profileSendStats()`. */
function sessionStats(since: number, counts: Partial<Record<"joined" | "changed" | "newcomer" | "request" | "repair", [number, number]>> = {}) {
  const byReason = { joined: { count: 0, bytes: 0 }, changed: { count: 0, bytes: 0 }, newcomer: { count: 0, bytes: 0 }, request: { count: 0, bytes: 0 }, repair: { count: 0, bytes: 0 } }
  for (const [reason, [count, bytes]] of Object.entries(counts)) byReason[reason as keyof typeof byReason] = { count, bytes }
  return { since, byReason }
}

const ADDRESS = "@ana:casa.pt"
const CHANNEL = "!lagar:casa.pt"
const FREE_TEXT = "a minha frase secreta"

function bridgeThatSends(): { bridge: EnclaveBridge; sent: CorpoDoBug[]; enviar: ReturnType<typeof vi.fn> } {
  const sent: CorpoDoBug[] = []
  const enviar = vi.fn(async (corpo: CorpoDoBug) => {
    sent.push(corpo)
    return { ok: true as const }
  })
  return { bridge: { bugs: { plataforma: "web", suportado: async () => true, enviar } } as unknown as EnclaveBridge, sent, enviar }
}

function signalOf(corpo: CorpoDoBug): CrashSignal {
  const [heading, json] = corpo.descricao.split("\n")
  expect(heading).toBe(SIGNAL_HEADING)
  return JSON.parse(json!) as CrashSignal
}

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
}

/** A crash whose message, stack and components carry an address, a channel and free text. */
function dirtyError(): Error {
  const error = new TypeError(`Cannot read properties of undefined (reading 'x') ${ADDRESS} ${CHANNEL} ${FREE_TEXT} "${FREE_TEXT}.js:1:2"`)
  error.stack = [
    `TypeError: ${error.message}`,
    "    at Shell (https://orwell.pt/app/assets/index-AbC123.js:12:3456)",
    "    at renderWithHooks (https://orwell.pt/app/assets/vendor-Xy9.js:1:200)",
  ].join("\n")
  return error
}

describe("the automatic crash signal", () => {
  beforeEach(() => {
    forgetCrashSignal()
    clearDiagnostics()
    setVisibility("visible")
  })
  afterEach(() => {
    forgetCrashSignal()
    clearDiagnostics()
    setVisibility("visible")
  })

  it("a page that ends cleanly (pagehide) leaves no signal", async () => {
    startExitMark()
    window.dispatchEvent(new Event("pagehide"))
    simulateNextStart()
    startExitMark()
    const { bridge, enviar } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("none")
    expect(enviar).not.toHaveBeenCalled()
  })

  it("a page that died while visible sends one unclean-exit signal at the next start, contact off", async () => {
    setCounterSource(() => ({ channels: 40, entries: 5120 }))
    startExitMark()
    setExitPhase("seed")
    setExitPhase("catch-up")
    // The tab dies: no pagehide.
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(sent).toHaveLength(1)
    expect(sent[0]!.contacto).toBe(false)
    expect(sent[0]!.detalhes).toBeUndefined()
    expect(EsquemaDoBug.safeParse(sent[0]).success).toBe(true)
    expect(signalOf(sent[0]!)).toEqual({
      signal: 1,
      version: VERSAO_DA_APP,
      source: "unclean-exit",
      phase: "catch-up",
      platform: "desktop",
      visible: true,
      counters: { channels: 40, entries: 5120 },
    })
    // One per start.
    expect(await sendCrashSignal(bridge)).toBe("none")
  })

  it("a death in the opening carries the vault size in MB and the last startup step reached", async () => {
    resetStartupProgress()
    try {
      startExitMark()
      noteVaultFileSize(7_686_359)
      marcarArranque("bundle")
      marcarArranque("kdf-inicio")
      // Not a startup step: never in the signal.
      marcarArranque("something-else")
      // The tab dies during the derivation: no pagehide, no phase change, no timer.
      simulateNextStart()
      startExitMark()
      const { bridge, sent } = bridgeThatSends()
      expect(await sendCrashSignal(bridge)).toBe("sent")
      const signal = signalOf(sent[0]!)
      expect(signal.phase).toBe("unlock")
      expect(signal.counters).toEqual({ vaultMB: 7, step: "kdf-inicio" })
    } finally {
      resetStartupProgress()
    }
  })

  it("counters carry the held live MB, and each catch-up page refreshes the mark (A-095)", async () => {
    let entries = 100
    let retained = 0
    setCounterSource(() => ({ channels: 3, entries }))
    setRetainedLiveSource(() => retained)
    try {
      startExitMark()
      setExitPhase("catch-up")
      // Two catch-up pages later, well inside the 30 s refresh.
      entries = 1_058
      retained = 5_400_000
      refreshExitMark()
      // The tab dies: no pagehide, no phase change, no timer.
      simulateNextStart()
      startExitMark()
      const { bridge, sent } = bridgeThatSends()
      expect(await sendCrashSignal(bridge)).toBe("sent")
      expect(signalOf(sent[0]!).counters).toEqual({ channels: 3, entries: 1_058, retainedLiveMB: 5 })
    } finally {
      setRetainedLiveSource(null)
    }
  })

  it("the held live MB read back from storage passes the closed list (A-095)", async () => {
    sessionStorage.setItem(
      "orwell.exitMark",
      JSON.stringify({ v: 1, build: "x", at: Date.now(), phase: "catch-up", platform: "phone", visible: true, counters: { retainedLiveMB: 9, entries: 4, [ADDRESS]: 1 } }),
    )
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge)
    expect(signalOf(sent[0]!).counters).toEqual({ entries: 4, retainedLiveMB: 9 })
    expect(sent[0]!.descricao).not.toContain(ADDRESS)
    forgetCrashSignal()
    sessionStorage.setItem(
      "orwell.exitMark",
      JSON.stringify({ v: 1, build: "x", at: Date.now(), phase: "catch-up", platform: "phone", visible: true, counters: { retainedLiveMB: "9 MB" } }),
    )
    simulateNextStart()
    startExitMark()
    const second = bridgeThatSends()
    await sendCrashSignal(second.bridge)
    expect(signalOf(second.sent[0]!).counters).toEqual({})
  })

  it("the vault size and the step read back from storage pass the closed list", async () => {
    sessionStorage.setItem(
      "orwell.exitMark",
      JSON.stringify({ v: 1, build: "x", at: Date.now(), phase: "unlock", platform: "phone", visible: true, counters: { vaultMB: 12, step: "a free text" } }),
    )
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(signalOf(sent[0]!).counters).toEqual({ vaultMB: 12 })
  })

  it("a page that died while hidden is counted apart: visible false", async () => {
    startExitMark()
    setVisibility("hidden")
    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event("visibilitychange"))
    simulateNextStart()
    setVisibility("visible")
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge)
    expect(signalOf(sent[0]!).visible).toBe(false)
  })

  it("the crash card sends a screen-crash signal at the next start: name, frames, components, engine phrase", async () => {
    startExitMark()
    setExitPhase("idle")
    recordScreenCrash("inner", dirtyError(), "\n    at ChatScreen (x.js:1:1)\n    at Shell (x.js:2:2)\n    at App (x.js:3:3)")
    window.dispatchEvent(new Event("pagehide"))
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    const signal = signalOf(sent[0]!)
    expect(signal).toMatchObject({
      source: "screen-crash",
      boundary: "inner",
      error: "TypeError",
      phrase: "Cannot read properties of undefined",
      phase: "idle",
      frames: ["index-AbC123.js:12:3456", "vendor-Xy9.js:1:200"],
      components: ["ChatScreen", "Shell", "App"],
    })
  })

  it("the payload carries no address, no channel id and no free text", async () => {
    setCounterSource(() => ({ channels: 3, entries: 10 }))
    // The real shape, with what a mistake in the session could add: none of it travels.
    setProfileStatsSource(() => ({
      ...sessionStats(1, { joined: [2, 600], changed: [1, 300] }),
      to: ADDRESS,
      channel: CHANNEL,
      note: FREE_TEXT,
      userAgent: navigator.userAgent,
    }))
    recordDiagnostic({ kind: "error", code: "read-failed", outcome: "rooms" })
    recordDiagnostic({ kind: "error", code: "screen-crash", channel: CHANNEL, detail: `msg="TypeError: ${FREE_TEXT} ${ADDRESS}"` })
    startExitMark()
    recordScreenCrash("outer", dirtyError(), "\n    at ChatScreen (x.js:1:1)\n    at Shell")
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge)
    const text = JSON.stringify(sent[0])
    for (const forbidden of [ADDRESS, CHANNEL, "casa.pt", "lagar", "ana", FREE_TEXT, "secreta", "reading", "orwell.pt", navigator.userAgent, "Mozilla", "since"]) {
      expect(text).not.toContain(forbidden)
    }
    // Every string in the signal is from a closed form: a name, a frame, a phase, a fixed phrase.
    const signal = signalOf(sent[0]!)
    const strings: string[] = []
    JSON.stringify(signal, (key, value: unknown) => {
      if (typeof value === "string") strings.push(value)
      if (key !== "" && typeof value === "object" && value !== null && !Array.isArray(value)) for (const k of Object.keys(value)) strings.push(k)
      return value
    })
    for (const value of strings) {
      const closed =
        /^[A-Za-z][A-Za-z0-9_$.-]{0,47}$/.test(value) ||
        /^[\w.-]{1,80}:\d+:\d+$/.test(value) ||
        (ENGINE_PHRASES as readonly string[]).includes(value) ||
        value === VERSAO_DA_APP
      expect(closed, value).toBe(true)
    }
    // The platform is one of three words; no user agent, no OS, no version of either.
    expect(["phone", "desktop", "app"]).toContain(signal.platform)
    expect(Object.keys(signal).sort()).toEqual(["boundary", "components", "counters", "error", "frames", "phase", "phrase", "platform", "signal", "source", "version"])
    expect(signal.counters).toEqual({
      channels: 3,
      entries: 10,
      profilesSent: { joined: { count: 2, bytes: 600 }, changed: { count: 1, bytes: 300 } },
      failedReads: { rooms: 1 },
    })
  })

  /*
    Error 901 in the field was React error 185, but the signal said only
    "Minified React error": the number had to be decoded from the frames by
    hand (audit A-026). The number is a fixed code, so it travels; nothing else
    of the message does.
  */
  it("keeps the React error code: Minified React error #185 sends the phrase and code 185, no other text", async () => {
    startExitMark()
    recordScreenCrash(
      "outer",
      new Error(`Minified React error #185; visit https://react.dev/errors/185 for the full message ${FREE_TEXT} ${ADDRESS}`),
    )
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(EsquemaDoBug.safeParse(sent[0]).success).toBe(true)
    const signal = signalOf(sent[0]!)
    expect(signal.phrase).toBe("Minified React error")
    expect(signal.reactCode).toBe(185)
    const text = JSON.stringify(sent[0])
    for (const forbidden of [ADDRESS, FREE_TEXT, "react.dev", "visit"]) expect(text).not.toContain(forbidden)
  })

  it("a React code read back from storage passes only as a small whole number", async () => {
    startExitMark()
    recordScreenCrash("outer", new Error("x"))
    const pending = JSON.parse(localStorage.getItem("orwell.crashSignal.pending")!) as Record<string, unknown>
    localStorage.setItem("orwell.crashSignal.pending", JSON.stringify({ ...pending, reactCode: `185 ${FREE_TEXT}` }))
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(signalOf(sent[0]!).reactCode).toBeUndefined()
    expect(JSON.stringify(sent[0])).not.toContain(FREE_TEXT)
  })

  it("the message goes only as a fixed engine phrase, never otherwise", () => {
    startExitMark()
    recordScreenCrash("outer", new Error(`${FREE_TEXT} ${ADDRESS}`))
    simulateNextStart()
    startExitMark()
    const pending = JSON.parse(localStorage.getItem("orwell.crashSignal.pending")!) as CrashSignal
    expect(pending.phrase).toBeUndefined()
    expect(JSON.stringify(pending)).not.toContain("secreta")
  })

  it("one per crash key per day, three per day per device", async () => {
    const now = Date.parse("2026-11-23T10:00:00Z")
    const send = async (phase: "unlock" | "seed" | "connect" | "catch-up" | "idle", at: number): Promise<string> => {
      // A page that starts clean, reaches `phase`, and dies.
      simulateNextStart()
      localStorage.removeItem("orwell.exitMark")
      localStorage.removeItem("orwell.crashSignal.pending")
      startExitMark()
      setExitPhase(phase)
      simulateNextStart()
      startExitMark()
      return sendCrashSignal(bridgeThatSends().bridge, at)
    }
    expect(await send("seed", now)).toBe("sent")
    // The same key again the same day: dropped.
    expect(await send("seed", now + 1000)).toBe("dropped")
    expect(await send("connect", now + 2000)).toBe("sent")
    expect(await send("catch-up", now + 3000)).toBe("sent")
    // A fourth key the same day: past the device cap.
    expect(await send("idle", now + 4000)).toBe("dropped")
    // The next day, the first key goes again.
    expect(await send("seed", now + 24 * 3_600_000 + 1)).toBe("sent")
  })

  it("the setting is on by default; off sends nothing and drops what waits", async () => {
    expect(crashSignalOn()).toBe(true)
    startExitMark()
    simulateNextStart()
    startExitMark()
    setCrashSignalOn(false)
    const { bridge, enviar } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("none")
    expect(enviar).not.toHaveBeenCalled()
    expect(localStorage.getItem("orwell.crashSignal.pending")).toBeNull()
    setCrashSignalOn(true)
    expect(crashSignalOn()).toBe(true)
  })

  it("keeps the last signal sent, word for word, for the setting", async () => {
    expect(lastSignalSent()).toBeNull()
    startExitMark()
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge, 1_800_000_000_000)
    expect(lastSignalSent()).toEqual({ at: 1_800_000_000_000, text: sent[0]!.descricao })
  })

  it("a network failure keeps the signal for the next start; a refusal drops it", async () => {
    startExitMark()
    simulateNextStart()
    startExitMark()
    const offline = { bugs: { plataforma: "web", suportado: async () => true, enviar: async () => Promise.reject(new Error("could not reach the homeserver")) } } as unknown as EnclaveBridge
    expect(await sendCrashSignal(offline)).toBe("kept")
    simulateNextStart()
    startExitMark()
    const refused = { bugs: { plataforma: "web", suportado: async () => true, enviar: async () => Promise.reject(new Error("too many bug reports sent")) } } as unknown as EnclaveBridge
    expect(await sendCrashSignal(refused)).toBe("dropped")
    window.dispatchEvent(new Event("pagehide"))
    simulateNextStart()
    startExitMark()
    expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
  })

  it("a server without the bug route: nothing is sent", async () => {
    startExitMark()
    simulateNextStart()
    startExitMark()
    const enviar = vi.fn()
    const bridge = { bugs: { plataforma: "web", suportado: async () => false, enviar } } as unknown as EnclaveBridge
    expect(await sendCrashSignal(bridge)).toBe("dropped")
    expect(enviar).not.toHaveBeenCalled()
  })

  it("storage that throws: no mark, no signal, no throw", async () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })
    try {
      expect(() => startExitMark()).not.toThrow()
      expect(() => setExitPhase("idle")).not.toThrow()
      expect(() => recordScreenCrash("outer", new Error("x"))).not.toThrow()
      expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
      expect(crashSignalOn()).toBe(true)
    } finally {
      getItem.mockRestore()
      setItem.mockRestore()
    }
  })
})

describe("no false signals (1.3.32)", () => {
  beforeEach(() => {
    forgetCrashSignal()
    setVisibility("visible")
  })
  afterEach(() => {
    vi.useRealTimers()
    forgetCrashSignal()
    setVisibility("visible")
    Reflect.deleteProperty(document, "wasDiscarded")
  })

  /** Another tab of the same browser: the same local storage, its own session storage. */
  function anotherTab(): void {
    sessionStorage.clear()
    simulateNextStart()
    startExitMark()
  }

  it("a second tab that opens while the first lives, hidden, sends nothing", async () => {
    startExitMark()
    setExitPhase("idle")
    setVisibility("hidden")
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    setVisibility("visible")
    anotherTab()
    const { bridge, enviar } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("none")
    expect(enviar).not.toHaveBeenCalled()
  })

  it("a second tab that opens while the first lives on screen sends nothing either", async () => {
    startExitMark()
    setExitPhase("idle")
    anotherTab()
    expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
  })

  it("a mark left in the shared key by 1.3.30 or 1.3.31 is not read in a browser, and is cleared", async () => {
    localStorage.setItem("orwell.exitMark", JSON.stringify({ v: 1, build: "1.3.31", at: Date.now() - 1_000, phase: "idle", visible: false, counters: {} }))
    startExitMark()
    expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
    expect(localStorage.getItem("orwell.exitMark")).toBeNull()
  })

  it("after pagehide nothing writes the mark again: visibility, phase, reconnect, the 30 s refresh", async () => {
    vi.useFakeTimers()
    startExitMark()
    window.dispatchEvent(new Event("pagehide"))
    setVisibility("hidden")
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    setExitPhase("seed")
    captureBeforeReconnect()
    vi.advanceTimersByTime(61_000)
    expect(sessionStorage.getItem("orwell.exitMark")).toBeNull()
    simulateNextStart()
    setVisibility("visible")
    startExitMark()
    expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
  })

  it("pagehide persisted then kill reports unclean-exit", async () => {
    vi.useFakeTimers()
    startExitMark()
    setExitPhase("catch-up")
    // iOS: screen lock. The page goes to the back-forward cache, still visible at pagehide.
    window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }))
    // Frozen: nothing rewrites the mark, the 30 s refresh included.
    vi.advanceTimersByTime(61_000)
    expect(JSON.parse(sessionStorage.getItem("orwell.exitMark") ?? "null")).toMatchObject({ phase: "catch-up", visible: false })
    // Killed while frozen: no pageshow. The next start reports a hidden death.
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(signalOf(sent[0]!)).toMatchObject({ source: "unclean-exit", phase: "catch-up", visible: false })
  })

  it("back from the back-forward cache the page marks again, and a death after that still reports", async () => {
    startExitMark()
    window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }))
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }))
    setExitPhase("idle")
    // Dies on screen: no pagehide.
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(signalOf(sent[0]!)).toMatchObject({ source: "unclean-exit", phase: "idle", visible: true })
  })

  it("a tab the browser discarded while hidden is not a crash", async () => {
    startExitMark()
    setVisibility("hidden")
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    simulateNextStart()
    setVisibility("visible")
    Object.defineProperty(document, "wasDiscarded", { configurable: true, value: true })
    startExitMark()
    expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
  })

  it("a page killed while visible still reports, also when the browser calls the reload a discard", async () => {
    startExitMark()
    setExitPhase("connect")
    simulateNextStart()
    Object.defineProperty(document, "wasDiscarded", { configurable: true, value: true })
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(signalOf(sent[0]!)).toMatchObject({ source: "unclean-exit", phase: "connect", visible: true })
  })

  it("in the desktop app the mark outlives the window: a death before a restart still reports", async () => {
    setHostKind("electron")
    startExitMark()
    setExitPhase("idle")
    // The app restarts: a new renderer, no session storage.
    sessionStorage.clear()
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(signalOf(sent[0]!)).toMatchObject({ source: "unclean-exit", platform: "app", visible: true })
  })
})

describe("the counters' filters", () => {
  it("profile counts: the session's shape, only the known reasons, whole count and bytes, only with a send", () => {
    expect(readSessionProfileStats(undefined)).toBeNull()
    expect(readSessionProfileStats(Promise.resolve(sessionStats(1)))).toBeNull()
    expect(readSessionProfileStats({ byReason: {} })).toBeNull()
    expect(readSessionProfileStats(sessionStats(5, { joined: [3, 900], request: [2, 400] }))).toEqual({
      since: 5,
      byReason: { joined: { count: 3, bytes: 900 }, request: { count: 2, bytes: 400 } },
    })
    expect(
      sanitizeProfileCounts({
        joined: { count: 3, bytes: 4096 },
        other: { count: 9, bytes: 1 },
        repair: { count: -1, bytes: 10 },
        newcomer: { count: 1.5, bytes: 10 },
        changed: { count: 0, bytes: 0 },
        request: 2,
      }),
    ).toEqual({ joined: { count: 3, bytes: 4096 } })
    expect(sanitizeProfileCounts({ joined: 3, bytes: 10 })).toBeUndefined()
  })

  it("profile counts survive a reconnect: the counts of the last connection are carried", () => {
    let stats = sessionStats(1_000, { joined: [110, 7_500_000] })
    setProfileStatsSource(() => stats)
    expect(pageProfileCounts()).toEqual({ joined: { count: 110, bytes: 7_500_000 } })
    stats = sessionStats(1_000, { joined: [112, 7_600_000], request: [1, 50] })
    // The App writes the mark when the connection leaves "online": the last counts of that connection.
    startExitMark()
    captureBeforeReconnect()
    // `connect()` starts the counts again, with a new `since`.
    stats = sessionStats(2_000)
    expect(pageProfileCounts()).toEqual({ joined: { count: 112, bytes: 7_600_000 }, request: { count: 1, bytes: 50 } })
    stats = sessionStats(2_000, { changed: [3, 300], joined: [1, 10] })
    expect(pageProfileCounts()).toEqual({ joined: { count: 113, bytes: 7_600_010 }, request: { count: 1, bytes: 50 }, changed: { count: 3, bytes: 300 } })
    // A reset inside the same millisecond still reads as a new connection.
    stats = sessionStats(2_000)
    expect(pageProfileCounts()).toEqual({ joined: { count: 113, bytes: 7_600_010 }, request: { count: 1, bytes: 50 }, changed: { count: 3, bytes: 300 } })
    const mark = JSON.parse(sessionStorage.getItem("orwell.exitMark")!) as { counters: { profilesSent: unknown } }
    expect(mark.counters.profilesSent).toEqual({ joined: { count: 112, bytes: 7_600_000 }, request: { count: 1, bytes: 50 } })
  })

  it("the platform: three classes, the app first, a phone by its browser or by touch on a narrow screen", () => {
    expect(platformOf({ app: true, touch: true, narrow: true, mobile: true })).toBe("app")
    expect(platformOf({ app: false, touch: false, narrow: false, mobile: true })).toBe("phone")
    expect(platformOf({ app: false, touch: true, narrow: true, mobile: false })).toBe("phone")
    expect(platformOf({ app: false, touch: true, narrow: false, mobile: false })).toBe("desktop")
    expect(platformOf({ app: false, touch: false, narrow: true, mobile: false })).toBe("desktop")
  })

  it("the desktop host is the app, in the mark and in the signal", async () => {
    setHostKind("electron")
    startExitMark()
    recordScreenCrash("outer", new TypeError("x"))
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge)
    expect(signalOf(sent[0]!).platform).toBe("app")
    expect((JSON.parse(localStorage.getItem("orwell.exitMark")!) as { platform: string }).platform).toBe("app")
  })

  it("failed reads: by name from the report log, with the repeat count", () => {
    expect(failedReadsFromLog(["10:00:00 action vault-locked"])).toBeUndefined()
    expect(failedReadsFromLog(["10:00:00 error read-failed rooms x3", "10:00:01 error read-failed pins", "10:00:02 error read-failed rooms"])).toEqual({ rooms: 4, pins: 1 })
  })
})

/**
 * The start-up loop breaker against a memory-kill loop (A-094) and a crash
 * card that repeats on every open (A-148).
 */
describe("the start-up loop on a phone (A-094, A-148)", () => {
  const original = pageControl.reload
  beforeEach(() => {
    forgetCrashSignal()
    forgetReloads()
    pageControl.reload = vi.fn() as unknown as () => void
    setVisibility("visible")
  })
  afterEach(() => {
    pageControl.reload = original
    forgetCrashSignal()
    forgetReloads()
    vi.useRealTimers()
  })

  /** A page that started, reached `phase` and was killed on screen, without `pagehide`. */
  function killedOnScreen(at: number, phase = "catch-up"): void {
    sessionStorage.setItem("orwell.exitMark", JSON.stringify({ v: 1, build: VERSAO_DA_APP, at, phase, visible: true, counters: {} }))
  }

  it("three phone kills over 6 min trip the loop card", () => {
    const t = 7_000_000
    killedOnScreen(t)
    expect(noteStart(t + 1_000).loop).toBe(false)
    simulateNextStart()
    killedOnScreen(t + 180_000)
    expect(noteStart(t + 181_000).loop).toBe(false)
    simulateNextStart()
    killedOnScreen(t + 360_000)
    expect(noteStart(t + 361_000).loop).toBe(true)
  })

  it("kills in different phases do not make a loop", () => {
    const t = 8_000_000
    const phases = ["unlock", "seed", "catch-up"]
    for (let i = 0; i < 3; i++) {
      killedOnScreen(t + i * 60_000, phases[i])
      expect(noteStart(t + i * 60_000 + 1_000).loop).toBe(false)
      simulateNextStart()
    }
  })

  it("kills more than 10 min apart do not make a loop", () => {
    const t = 9_000_000
    for (let i = 0; i < 3; i++) {
      killedOnScreen(t + i * 400_000)
      expect(noteStart(t + i * 400_000 + 1_000).loop).toBe(false)
      simulateNextStart()
    }
  })

  it("4 screen-crash restarts within the window give loop === true", () => {
    let loop = false
    for (let i = 0; i < 4; i++) {
      startExitMark()
      setExitPhase("catch-up")
      // Error 901: the crash card shows, and the person taps its Reload.
      recordScreenCrash("outer", new TypeError("x"))
      reloadPage("crash-card")
      window.dispatchEvent(new Event("pagehide"))
      simulateNextStart()
      loop = noteStart().loop
      if (i < 2) expect(loop).toBe(false)
    }
    expect(loop).toBe(true)
  })

  it("the loop card's Reload does not clear the deaths: the next kill shows the card again", () => {
    const t = Date.now()
    for (let i = 0; i < 3; i++) {
      killedOnScreen(t - 60_000 + i * 10_000)
      noteStart(t - 59_000 + i * 10_000)
      simulateNextStart()
    }
    reloadPage("loop-card")
    killedOnScreen(t + 1_000)
    expect(noteStart(t + 2_000).loop).toBe(true)
  })

  it("a page that lives 5 min in idle clears the deaths", () => {
    vi.useFakeTimers()
    const t = Date.now()
    for (let i = 0; i < 2; i++) {
      killedOnScreen(t + i * 10_000)
      noteStart(t + i * 10_000 + 1_000)
      simulateNextStart()
    }
    sessionStorage.removeItem("orwell.exitMark")
    startExitMark()
    setExitPhase("idle")
    vi.advanceTimersByTime(5 * 60_000)
    simulateNextStart()
    killedOnScreen(Date.now())
    expect(noteStart(Date.now() + 1_000).loop).toBe(false)
  })
})
