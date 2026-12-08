import type { OfficialBotEntry } from "@enclave/protocol"
import type { PluginState } from "./state.js"

/**
 * What a plugin gets from the host. Nothing here reaches the session directly:
 * a plugin sends through `post` (which keeps the rate cap) and, for the
 * welcome bot only, reads members and reactions through `Community`. That is
 * how the permissions manifest stays true: a plugin cannot do what its
 * context does not hand it.
 */
export interface PluginContext<E extends OfficialBotEntry = OfficialBotEntry> {
  entry: E
  /**
   * Sends a text into every room of the entry (or the default room). Resolves
   * with the message ids, once the bot's queue has the messages. Waits, never
   * drops, when the rate cap is reached.
   */
  post(text: string, options?: { mentions?: string[]; room?: string }): Promise<string[]>
  state: PluginState
  /** `fetch`, so the tests can give a fake one. No test reaches the network. */
  fetch: typeof fetch
  now(): number
  /** Timers, for the same reason. */
  clock: Clock
  /** One line in the host's log. Never content, never a secret. */
  log(line: string): void
}

export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(id: unknown): void
}

export const REAL_CLOCK: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

export interface RunningPlugin {
  stop(): Promise<void>
}

/**
 * A loop that runs `step` and waits what it returns before the next run. One
 * run at a time, never two: a slow feed does not pile up reads.
 */
export function repeatEvery(clock: Clock, firstDelayMs: number, step: () => Promise<number>): RunningPlugin {
  let stopped = false
  let timer: unknown = null
  let running: Promise<void> = Promise.resolve()
  const schedule = (ms: number): void => {
    if (stopped) return
    timer = clock.setTimeout(() => {
      timer = null
      running = step().then(
        (next) => schedule(next),
        () => schedule(60_000),
      )
    }, ms)
  }
  schedule(firstDelayMs)
  return {
    async stop() {
      stopped = true
      if (timer !== null) clock.clearTimeout(timer)
      await running
    },
  }
}

/**
 * The wait after `failures` failures in a row: the normal interval doubled per
 * failure, up to six hours, and never less than what the other side asked for.
 */
export function backoffDelay(intervalMs: number, failures: number, askedMs = 0): number {
  const backoff = failures <= 0 ? intervalMs : Math.min(intervalMs * 2 ** Math.min(failures, 16), 6 * 3600_000)
  return Math.max(backoff, askedMs)
}

/** `Retry-After` in seconds or as a date, in ms from now. 0 when absent or unreadable. */
export function retryAfterMs(value: string | null, now: number): number {
  if (!value) return 0
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000
  const data = Date.parse(value)
  return Number.isNaN(data) ? 0 : Math.max(0, data - now)
}

/** Reads a response body as text, at most `max` bytes. Past it, throws. */
export async function readLimitedText(response: Response, max: number): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ""
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => {})
      throw new Error(`the response is larger than ${max} bytes`)
    }
    parts.push(value)
  }
  const all = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.byteLength
  }
  return new TextDecoder().decode(all)
}

export const USER_AGENT = "orwell-official-bots/1"
