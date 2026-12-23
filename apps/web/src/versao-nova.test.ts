import { afterEach, describe, expect, it, vi } from "vitest"
import { pararPelaVersaoNova } from "./versao-nova.js"

/**
 * A new version does not end a call (1.4.17).
 *
 * The tab that learns a new version is out stops writing at once: it releases
 * the account, and releasing the account leaves the call. The watch runs every
 * three minutes and on focus, so every deploy ended every call of the web in
 * three minutes. The header of `version-watch.ts` already said that a reload
 * in the middle of a call "is worse than running old".
 *
 * Now the banner shows at once, and the tab stops writing when the call ends.
 */
afterEach(() => vi.useRealTimers())

describe("pararPelaVersaoNova", () => {
  it("with no call, it says so and stops at once", () => {
    const avisar = vi.fn()
    const parar = vi.fn()
    pararPelaVersaoNova({ emChamada: () => false, avisar, parar })
    expect(avisar).toHaveBeenCalledExactlyOnceWith(false)
    expect(parar).toHaveBeenCalledTimes(1)
  })

  it("with a call open, it says so at once, and stops only when the call ends", () => {
    vi.useFakeTimers()
    let emChamada = true
    const avisar = vi.fn()
    const parar = vi.fn()
    pararPelaVersaoNova({ emChamada: () => emChamada, avisar, parar })
    expect(avisar).toHaveBeenCalledExactlyOnceWith(true)
    vi.advanceTimersByTime(10 * 60_000)
    expect(parar).not.toHaveBeenCalled()
    emChamada = false
    vi.advanceTimersByTime(2_000)
    expect(parar).toHaveBeenCalledTimes(1)
    // Once: nothing keeps asking after it stopped.
    vi.advanceTimersByTime(60_000)
    expect(parar).toHaveBeenCalledTimes(1)
    expect(avisar).toHaveBeenLastCalledWith(false)
    expect(avisar).toHaveBeenCalledTimes(2)
  })
})
