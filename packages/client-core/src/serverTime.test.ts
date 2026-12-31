import { describe, expect, it } from "vitest"
import { FOLGA_DO_RELOGIO_MS, horaDoServidor } from "./serverTime.js"
import { comoNoEcra } from "./votos.js"

/** Report 440: the times on screen went back and forth because one computer's clock was wrong. */
const AGORA = Date.UTC(2026, 11, 23, 15, 0, 20)
const MINUTO = Math.floor(AGORA / 60_000)
const INICIO = MINUTO * 60_000

describe("the time shown when the author's clock is wrong", () => {
  it("keeps the author's time when it is close to the server's", () => {
    for (const certa of [AGORA, INICIO - FOLGA_DO_RELOGIO_MS, INICIO + 59_999 + FOLGA_DO_RELOGIO_MS]) {
      expect(horaDoServidor(certa, MINUTO, AGORA)).toBeUndefined()
    }
  })

  it("takes the server's time when the author's clock is ahead or behind", () => {
    for (const errada of [AGORA + 30 * 60_000, AGORA - 3 * 3_600_000, INICIO - FOLGA_DO_RELOGIO_MS - 1]) {
      expect(horaDoServidor(errada, MINUTO, AGORA)).toBe(INICIO)
    }
  })

  it("does not use a server minute that is missing or not a real time", () => {
    for (const minuto of [undefined, 0, 1, Number.NaN]) expect(horaDoServidor(AGORA, minuto, AGORA)).toBeUndefined()
    // Far in the future: bound, never past one day after this device's clock.
    expect(horaDoServidor(AGORA, 2e11, AGORA)).toBe(AGORA + 86_400_000)
  })

  it("puts the time on what the screen reads, and never on the signed payload", () => {
    const payload = { t: "message", sentAt: 5, body: "olá" }
    expect(comoNoEcra({ payload })).toBe(payload)
    expect(comoNoEcra({ payload, horaDoServidor: INICIO }).sentAt).toBe(INICIO)
    expect(payload.sentAt).toBe(5)
  })
})
