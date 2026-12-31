/**
 * The seasonal touches of 1.4.14: the window, the greetings, and the gate.
 *
 * Everything here is decided on the device. The greeting is matched on the
 * text this device already decrypted to show; nothing is sent, stored or
 * reported, and the server never learns that a message was a greeting or that
 * anything played. One switch turns it all off ("Seasonal touches", Settings, next to
 * the theme), on by default and kept on this device only. Outside the window
 * nothing shows at all, the switch included.
 */

/**
 * The season: from 15 December 00:00 to 6 January 23:59 (to the last
 * millisecond), local time, every year. Across the year boundary: December
 * from the 15th, and January up to the 6th.
 */
export function epocaDeInverno(date: Date): boolean {
  const time = date.getTime()
  if (!Number.isFinite(time)) return false
  const month = date.getMonth()
  const day = date.getDate()
  return (month === 11 && day >= 15) || (month === 0 && day <= 6)
}

/**
 * The "Seasonal touches" switch, in this device's `localStorage` and nowhere
 * else: not in the synced preferences (`PREFS_KEY`), not in the vault, not on
 * the server. Its own key, read before React draws, so the opening knows
 * before its first frame. Only "off" is ever stored; anything else is on.
 */
export const SEASONAL_TOUCHES_KEY = "enclave.seasonalTouches"

/** Tells this tab the switch changed (the `storage` event only reaches other tabs). */
export const SEASONAL_TOUCHES_EVENT = "enclave:seasonal-touches"

function localStore(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

/** The switch is on: the default, and also when storage cannot be read. */
export function seasonalTouchesOn(storage: Pick<Storage, "getItem"> | null = localStore()): boolean {
  try {
    return storage?.getItem(SEASONAL_TOUCHES_KEY) !== "off"
  } catch {
    return true
  }
}

export function setSeasonalTouches(on: boolean, storage: Pick<Storage, "setItem" | "removeItem"> | null = localStore()): void {
  try {
    if (on) storage?.removeItem(SEASONAL_TOUCHES_KEY)
    else storage?.setItem(SEASONAL_TOUCHES_KEY, "off")
  } catch {
    // Blocked storage (private mode, cleared site data): nothing can be kept, and the switch reads as on.
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SEASONAL_TOUCHES_EVENT))
}

/** The fireworks may play now: in the window, and with the switch on. */
export function seasonalTouchesAllowed(date: Date = new Date(), storage: Pick<Storage, "getItem"> | null = localStore()): boolean {
  return epocaDeInverno(date) && seasonalTouchesOn(storage)
}

/**
 * The greetings, as `normalizeGreetingText` leaves them: lower case, no
 * accents, no apostrophes. "New Year's" is written "new years" for that
 * reason, and "Szczęśliwego Nowego Roku" as "szczesliwego nowego roku".
 *
 * Only the new year since 1.4.22: the Christmas greetings, and the snow they
 * brought here and to the opening screen, left with Christmas.
 */
export const SEASONAL_GREETINGS: readonly string[] = [
  "happy new year",
  "happy new years",
  "feliz ano novo",
  "bom ano novo",
  "prospero ano novo",
  "szczesliwego nowego roku",
]

/** Only the start of a long message is read: a greeting is not hidden at the end of an essay, and this keeps the cost flat. */
const MAX_CHARS = 4000

/**
 * Text folded for matching: compatibility-decomposed, accents and case off,
 * the Polish "ł" (which has no decomposition) as "l", apostrophes and the
 * inline formatting marks (`*`, `_`, `~`, backticks) dropped, and every run of
 * white space as one space.
 */
export function normalizeGreetingText(text: string): string {
  return text
    .slice(0, MAX_CHARS)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ł/g, "l")
    .replace(/['‘’ʼ`´*_~]/g, "")
    .replace(/\s+/g, " ")
}

/**
 * Whole phrases only: what comes before and after must not be a letter or a
 * digit. No lookbehind, on purpose: older Safari does not parse it, and a
 * regular expression that fails to parse takes the whole module down.
 */
const GREETING = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${SEASONAL_GREETINGS.join("|")})(?![\\p{L}\\p{N}])`, "u")

/** The text holds one of the new year greetings, as a whole phrase. */
export function hasSeasonalGreeting(text: string | undefined | null): boolean {
  if (typeof text !== "string" || text.length === 0) return false
  return GREETING.test(normalizeGreetingText(text))
}

/** One show per room at most this often. */
export const GREETING_ROOM_COOLDOWN_MS = 30_000

/** How many played messages the gate remembers. Old ones fall off first. */
const MAX_REMEMBERED = 500

/**
 * Which greeting may play now: at most once per message, and at most once every 30 s per
 * room. A message held back by the cooldown is spent all the same: it never
 * plays later, when the moment has passed.
 */
export class GreetingGate {
  readonly #seen = new Set<string>()
  readonly #lastByRoom = new Map<string, number>()

  constructor(
    readonly cooldownMs: number = GREETING_ROOM_COOLDOWN_MS,
    readonly maxRemembered: number = MAX_REMEMBERED,
  ) {}

  get size(): number {
    return this.#seen.size
  }

  /** True when this greeting may play now; the message is spent either way. */
  claim(room: string, messageKey: string, now: number): boolean {
    if (this.#seen.has(messageKey)) return false
    this.#seen.add(messageKey)
    while (this.#seen.size > this.maxRemembered) {
      const oldest = this.#seen.values().next().value
      if (oldest === undefined) break
      this.#seen.delete(oldest)
    }
    const last = this.#lastByRoom.get(room)
    if (last !== undefined && now - last < this.cooldownMs) return false
    this.#lastByRoom.set(room, now)
    return true
  }

  /** Tests only. */
  clear(): void {
    this.#seen.clear()
    this.#lastByRoom.clear()
  }
}

/** The one gate of this page: rooms remount, the gate stays. */
export const greetingGate = new GreetingGate()
