import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CorpoDoBug } from "@enclave/protocol"
import type { EnclaveBridge } from "../bridge.js"
import {
  AUTOMATIC_RELOADS,
  SIGNAL_HEADING,
  USER_RELOADS,
  forgetCrashSignal,
  noteStart,
  sendCrashSignal,
  setExitPhase,
  simulateNextStart,
  startExitMark,
  type CrashSignal,
} from "./crashSignal.js"
import { forgetReloads, onReloadLoop, pageControl, reloadLoopBlocked, reloadPage, LOOP_WINDOW_MS } from "./reloadPage.js"

function bridgeThatSends(): { bridge: EnclaveBridge; sent: CorpoDoBug[] } {
  const sent: CorpoDoBug[] = []
  const enviar = vi.fn(async (corpo: CorpoDoBug) => {
    sent.push(corpo)
    return { ok: true as const }
  })
  return { bridge: { bugs: { plataforma: "web", suportado: async () => true, enviar } } as unknown as EnclaveBridge, sent }
}

function signalOf(corpo: CorpoDoBug): CrashSignal {
  const [heading, json] = corpo.descricao.split("\n")
  expect(heading).toBe(SIGNAL_HEADING)
  return JSON.parse(json!) as CrashSignal
}

/** The page reloads: `pagehide` fires, then the next start of the same page. */
function leaveAndStartAgain(): void {
  window.dispatchEvent(new Event("pagehide"))
  simulateNextStart()
  startExitMark()
}

describe("programmatic reloads", () => {
  let reload: ReturnType<typeof vi.fn>
  const original = pageControl.reload
  beforeEach(() => {
    forgetCrashSignal()
    forgetReloads()
    reload = vi.fn()
    pageControl.reload = reload as unknown as () => void
  })
  afterEach(() => {
    pageControl.reload = original
    forgetCrashSignal()
    forgetReloads()
  })

  it.each(AUTOMATIC_RELOADS.map((reason) => [reason]))("an automatic reload (%s) is a clean end: it reloads and sends nothing", async (reason) => {
    startExitMark()
    setExitPhase("idle")
    expect(reloadPage(reason)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    leaveAndStartAgain()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("none")
    expect(sent).toHaveLength(0)
  })

  it("a tab that gives the vault to another (cedido) and then dies before the reload sends nothing", async () => {
    startExitMark()
    setExitPhase("idle")
    reloadPage("cedido")
    // No pagehide: the reload never came.
    simulateNextStart()
    startExitMark()
    expect(await sendCrashSignal(bridgeThatSends().bridge)).toBe("none")
  })

  it.each(USER_RELOADS.map((reason) => [reason]))("a reload the person asked for (%s) reloads and sends nothing", async (reason) => {
    startExitMark()
    expect(reloadPage(reason)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    leaveAndStartAgain()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("none")
    expect(sent).toHaveLength(0)
  })

  it("an automatic reload before the App started marking (main.tsx) sends nothing", async () => {
    reloadPage("cedido")
    simulateNextStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("none")
    expect(sent).toHaveLength(0)
  })

  it("the loop breaker is what sends auto-reload: once, at the next start, with the reason it stopped", async () => {
    startExitMark()
    setExitPhase("idle")
    const t = Date.now() - 30_000
    for (let i = 0; i < 3; i++) expect(reloadPage("retomar-recusado", t + i)).toBe(true)
    expect(reloadPage("outro-dono", t + 3)).toBe(false)
    expect(reloadPage("retomar-recusado", t + 4)).toBe(false)
    // The person taps the loop card's Reload.
    expect(reloadPage("loop-card")).toBe(true)
    leaveAndStartAgain()
    const { bridge, sent } = bridgeThatSends()
    expect(await sendCrashSignal(bridge)).toBe("sent")
    expect(sent).toHaveLength(1)
    const signal = signalOf(sent[0]!)
    expect(signal).toMatchObject({ signal: 1, source: "auto-reload", reason: "outro-dono", phase: "idle", visible: true })
    expect(sent[0]!.contacto).toBe(false)
    // Closed list only: no free text anywhere.
    expect(Object.keys(signal).sort()).toEqual(["counters", "phase", "platform", "reason", "signal", "source", "version", "visible"])
  })

  it("auto-reload signals count toward the same daily limits", async () => {
    for (let i = 0; i < 2; i++) {
      forgetReloads()
      startExitMark()
      const t = Date.now() + i * LOOP_WINDOW_MS * 2
      for (let j = 0; j < 4; j++) reloadPage("outro-dono", t + j)
      leaveAndStartAgain()
      const { bridge } = bridgeThatSends()
      const r = await sendCrashSignal(bridge)
      expect(r).toBe(i === 0 ? "sent" : "dropped")
      simulateNextStart()
    }
  })

  it("the fourth automatic reload within two minutes is not done: the loop card is asked for", () => {
    const shown = vi.fn()
    const stop = onReloadLoop(shown)
    const t = 1_000_000
    expect(reloadPage("outro-dono", t)).toBe(true)
    expect(reloadPage("espera-ao-retomar", t + 10_000)).toBe(true)
    expect(reloadPage("retomar-falhou", t + 20_000)).toBe(true)
    expect(reloadPage("retomar-sem-ponte", t + 30_000)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(3)
    expect(shown).toHaveBeenCalledWith("retomar-sem-ponte")
    expect(reloadLoopBlocked()).toBe("retomar-sem-ponte")
    // Still blocked while the loop goes on.
    expect(reloadPage("outro-dono", t + 40_000)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(3)
    stop()
  })

  it("the timestamps live in local storage: a new page still counts them", () => {
    const t = 2_000_000
    for (let i = 0; i < 3; i++) {
      reloadPage("outro-dono", t + i)
      forgetReloads({ keepStorage: true })
    }
    expect(reloadPage("outro-dono", t + 5)).toBe(false)
  })

  /*
    Error 145 in production (26/11/2026): a person who moves the account between
    two tabs ("Use this tab") four times in two minutes got the loop card. The
    tab that gives way reloads ("cedido"), and the count is in local storage,
    shared by the tabs. A handoff follows a tap in the other tab: it is not a
    loop, and it does not count.
  */
  it("a handoff between tabs (cedido) always reloads and does not count toward the loop", () => {
    const shown = vi.fn()
    const stop = onReloadLoop(shown)
    const t = 2_500_000
    for (let i = 0; i < 8; i++) {
      expect(reloadPage("cedido", t + i * 6_000)).toBe(true)
      forgetReloads({ keepStorage: true })
    }
    expect(reload).toHaveBeenCalledTimes(8)
    expect(shown).not.toHaveBeenCalled()
    // And handoffs do not bring a real loop closer: three other automatic reloads still pass.
    for (let i = 0; i < 3; i++) expect(reloadPage("outro-dono", t + 50_000 + i)).toBe(true)
    expect(reloadPage("outro-dono", t + 50_010)).toBe(false)
    stop()
  })

  it("a handoff while a real loop is blocked still reloads: the other tab is waiting for the vault", () => {
    const t = 2_700_000
    for (let i = 0; i < 4; i++) reloadPage("outro-dono", t + i)
    expect(reloadLoopBlocked()).toBe("outro-dono")
    expect(reloadPage("cedido", t + 10)).toBe(true)
  })

  it("past two minutes, an automatic reload is done again", () => {
    const t = 3_000_000
    for (let i = 0; i < 3; i++) reloadPage("outro-dono", t + i)
    expect(reloadPage("outro-dono", t + LOOP_WINDOW_MS + 10)).toBe(true)
  })

  it("the person's button still reloads while the loop is blocked, and starts the count again", () => {
    const t = 4_000_000
    for (let i = 0; i < 4; i++) reloadPage("outro-dono", t + i)
    expect(reload).toHaveBeenCalledTimes(3)
    expect(reloadPage("loop-card", t + 10)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(4)
    forgetReloads({ keepStorage: true })
    expect(reloadPage("outro-dono", t + 20)).toBe(true)
  })

  it("storage that throws: reloads still work and nothing throws", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    try {
      expect(() => reloadPage("cedido")).not.toThrow()
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      getItem.mockRestore()
      setItem.mockRestore()
    }
  })
})

describe("the start-up loop", () => {
  beforeEach(() => {
    forgetCrashSignal()
    forgetReloads()
  })
  afterEach(() => {
    forgetCrashSignal()
    forgetReloads()
  })

  /** A page that started and died on screen, `at` ms. */
  function diedVisible(at: number): void {
    sessionStorage.setItem("orwell.exitMark", JSON.stringify({ v: 1, build: "1.3.30", at, phase: "seed", visible: true, counters: {} }))
  }

  it("the third death on screen in the same phase within ten minutes is a loop; fewer is not (A-094)", () => {
    const t = 5_000_000
    for (let i = 0; i < 2; i++) {
      diedVisible(t + i * 10_000)
      expect(noteStart(t + i * 10_000 + 1_000).loop).toBe(false)
      simulateNextStart()
    }
    diedVisible(t + 40_000)
    expect(noteStart(t + 41_000).loop).toBe(true)
  })

  it("a death while hidden, or a clean end, does not count", () => {
    const t = 6_000_000
    for (let i = 0; i < 5; i++) {
      sessionStorage.setItem("orwell.exitMark", JSON.stringify({ v: 1, build: "1.3.30", at: t + i, phase: "idle", visible: false, counters: {} }))
      expect(noteStart(t + i + 1).loop).toBe(false)
      simulateNextStart()
    }
    for (let i = 0; i < 5; i++) {
      expect(noteStart(t + 100 + i).loop).toBe(false)
      simulateNextStart()
    }
  })

  it("noteStart runs once per page, and startExitMark still sends what the mark held", async () => {
    diedVisible(Date.now() - 1_000)
    noteStart()
    noteStart()
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge)
    expect(signalOf(sent[0]!)).toMatchObject({ source: "unclean-exit", phase: "seed", visible: true })
  })

  it("the loop card's Reload starts the automatic reload count again, and keeps the deaths (A-094)", () => {
    const reload = vi.fn()
    const original = pageControl.reload
    pageControl.reload = reload as unknown as () => void
    try {
      const t = Date.now()
      for (let i = 0; i < 4; i++) {
        diedVisible(t - 50_000 + i * 10_000)
        noteStart(t - 49_000 + i * 10_000)
        simulateNextStart()
      }
      for (let i = 0; i < 3; i++) reloadPage("outro-dono", t + i)
      reloadPage("loop-card")
      expect(reload).toHaveBeenCalledTimes(4)
      expect(reloadPage("outro-dono", t + 10)).toBe(true)
      diedVisible(t + 1_000)
      expect(noteStart(t + 2_000).loop).toBe(true)
    } finally {
      pageControl.reload = original
    }
  })

  it("loop card sends a start-loop signal (A-147)", async () => {
    const original = pageControl.reload
    pageControl.reload = vi.fn() as unknown as () => void
    try {
      const t = Date.now()
      for (let i = 0; i < 4; i++) {
        diedVisible(t - 50_000 + i * 10_000)
        noteStart(t - 49_000 + i * 10_000)
        simulateNextStart()
      }
      // The loop page: the card shows, the App never mounts, the person taps Reload.
      reloadPage("loop-card")
      // The next page reaches online and sends.
      startExitMark()
      const { bridge, sent } = bridgeThatSends()
      expect(await sendCrashSignal(bridge)).toBe("sent")
      expect(signalOf(sent[0]!)).toMatchObject({ source: "start-loop", phase: "seed", visible: true, counters: { deathsInWindow: 4 } })
    } finally {
      pageControl.reload = original
    }
  })

  it("repeated deaths put deathsInWindow in the unclean-exit signal (A-147)", async () => {
    const t = Date.now()
    for (let i = 0; i < 2; i++) {
      diedVisible(t - 20_000 + i * 10_000)
      noteStart(t - 19_000 + i * 10_000)
      simulateNextStart()
    }
    diedVisible(t - 1_000)
    startExitMark()
    const { bridge, sent } = bridgeThatSends()
    await sendCrashSignal(bridge)
    expect(signalOf(sent[0]!)).toMatchObject({ source: "unclean-exit", counters: { deathsInWindow: 3 } })
  })
})
