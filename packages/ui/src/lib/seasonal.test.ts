import { describe, expect, it } from "vitest"
import {
  epocaDeInverno,
  hasSeasonalGreeting,
  SEASONAL_TOUCHES_KEY,
  seasonalTouchesAllowed,
  seasonalTouchesOn,
  setSeasonalTouches,
  GREETING_ROOM_COOLDOWN_MS,
  GreetingGate,
} from "./seasonal.js"

/** A local date: month is 1-based here, to read like a calendar. */
function local(year: number, month: number, day: number, hours = 0, minutes = 0, seconds = 0, ms = 0): Date {
  return new Date(year, month - 1, day, hours, minutes, seconds, ms)
}

describe("epocaDeInverno: 15 December 00:00 to 6 January 23:59, local time", () => {
  it("opens at 15 December 00:00 and not a millisecond before", () => {
    expect(epocaDeInverno(local(2026, 12, 14, 23, 59, 59, 999))).toBe(false)
    expect(epocaDeInverno(local(2026, 12, 15, 0, 0, 0, 0))).toBe(true)
  })

  it("holds across the year boundary", () => {
    expect(epocaDeInverno(local(2026, 12, 20))).toBe(true)
    expect(epocaDeInverno(local(2026, 12, 31, 23, 59, 59, 999))).toBe(true)
    expect(epocaDeInverno(local(2027, 1, 1, 0, 0, 0, 0))).toBe(true)
    expect(epocaDeInverno(local(2027, 1, 3, 12))).toBe(true)
  })

  it("closes after 6 January 23:59", () => {
    expect(epocaDeInverno(local(2027, 1, 6, 23, 59, 59, 999))).toBe(true)
    expect(epocaDeInverno(local(2027, 1, 7, 0, 0, 0, 0))).toBe(false)
  })

  it("is shut for the rest of the year, every year", () => {
    for (const d of [local(2026, 11, 30), local(2027, 2, 1), local(2027, 6, 15), local(2027, 12, 1), local(2030, 12, 14)]) {
      expect(epocaDeInverno(d)).toBe(false)
    }
    expect(epocaDeInverno(local(2030, 12, 15))).toBe(true)
    expect(epocaDeInverno(local(2031, 1, 6))).toBe(true)
  })

  it("an invalid date is outside the window", () => {
    expect(epocaDeInverno(new Date(Number.NaN))).toBe(false)
  })
})

describe("hasSeasonalGreeting: whole phrases, any case, any accents", () => {
  it.each([
    "Happy new year!",
    "happy new year everyone",
    "HAPPY   NEW YEAR",
    "Happy New Year 2027 🎆",
    "Happy New Year's!",
    "Happy New Year’s Eve",
    "Feliz Ano Novo",
    "FELIZ ANO NOVO!!!",
    "feliz\nano novo",
    "**Feliz ano novo**",
    "Olá! Feliz ano novo, até já.",
    "Um bom ano novo para todos ✨",
    "Próspero Ano Novo",
    "Szczęśliwego Nowego Roku",
    "SZCZĘŚLIWEGO NOWEGO ROKU!",
    "szczesliwego nowego roku",
  ])("matches %j", (text) => {
    expect(hasSeasonalGreeting(text)).toBe(true)
  })

  it.each([
    "new year",
    "happy year",
    "unhappy new year",
    "happy new yearbook",
    "ano novo",
    "foi um bom ano",
    "feliz ano",
    "felizanonovo",
    "",
  ])("does not match %j", (text) => {
    expect(hasSeasonalGreeting(text)).toBe(false)
  })

  it.each(["Merry Christmas!", "Happy holidays", "Season's greetings", "Feliz Natal", "Boas festas a todos", "Wesołych Świąt"])(
    "Christmas is over: %j plays nothing (1.4.22)",
    (text) => {
      expect(hasSeasonalGreeting(text)).toBe(false)
    },
  )

  it("does not match a missing body", () => {
    expect(hasSeasonalGreeting(undefined)).toBe(false)
  })
})

describe("GreetingGate: once per message, once every 30 s per room", () => {
  it("plays once per message", () => {
    const gate = new GreetingGate()
    expect(gate.claim("room-a", "m1", 1_000)).toBe(true)
    expect(gate.claim("room-a", "m1", 1_000 + GREETING_ROOM_COOLDOWN_MS * 10)).toBe(false)
  })

  it("plays at most once every 30 s in the same room", () => {
    const gate = new GreetingGate()
    expect(gate.claim("room-a", "m1", 0)).toBe(true)
    expect(gate.claim("room-a", "m2", GREETING_ROOM_COOLDOWN_MS - 1)).toBe(false)
    expect(gate.claim("room-a", "m3", GREETING_ROOM_COOLDOWN_MS)).toBe(true)
  })

  it("a message held back by the cooldown never plays later", () => {
    const gate = new GreetingGate()
    gate.claim("room-a", "m1", 0)
    expect(gate.claim("room-a", "m2", 10)).toBe(false)
    expect(gate.claim("room-a", "m2", GREETING_ROOM_COOLDOWN_MS * 2)).toBe(false)
  })

  it("rooms have their own cooldown", () => {
    const gate = new GreetingGate()
    expect(gate.claim("room-a", "m1", 0)).toBe(true)
    expect(gate.claim("room-b", "m2", 5)).toBe(true)
  })

  it("the memory of played messages is bounded", () => {
    const gate = new GreetingGate(GREETING_ROOM_COOLDOWN_MS, 3)
    for (let i = 0; i < 10; i++) gate.claim(`room-${i}`, `m${i}`, 0)
    expect(gate.size).toBeLessThanOrEqual(3)
  })
})

describe("the seasonal touches setting: per device, on by default", () => {
  function memoryStorage(): Storage {
    const map = new Map<string, string>()
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
      clear: () => map.clear(),
      key: (i) => [...map.keys()][i] ?? null,
      get length() {
        return map.size
      },
    }
  }

  it("is on when nothing was ever stored", () => {
    expect(seasonalTouchesOn(memoryStorage())).toBe(true)
  })

  it("turns off and back on, in this device's storage only", () => {
    const storage = memoryStorage()
    setSeasonalTouches(false, storage)
    expect(seasonalTouchesOn(storage)).toBe(false)
    expect(storage.getItem(SEASONAL_TOUCHES_KEY)).toBe("off")
    setSeasonalTouches(true, storage)
    expect(seasonalTouchesOn(storage)).toBe(true)
  })

  it("a storage that throws (private mode, blocked site data) counts as on", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
    } as unknown as Storage
    expect(seasonalTouchesOn(broken)).toBe(true)
  })

  it("seasonalTouchesAllowed: only in the window, and only when the setting is on", () => {
    const storage = memoryStorage()
    expect(seasonalTouchesAllowed(local(2026, 12, 20), storage)).toBe(true)
    expect(seasonalTouchesAllowed(local(2026, 12, 1), storage)).toBe(false)
    setSeasonalTouches(false, storage)
    expect(seasonalTouchesAllowed(local(2026, 12, 20), storage)).toBe(false)
  })
})
