import type { OfficialBotEntry } from "@enclave/protocol"
import { USER_AGENT, repeatEvery, type PluginContext, type RunningPlugin } from "./plugin.js"

type UptimeEntry = Extract<OfficialBotEntry, { bot: "uptime" }>
type Check = UptimeEntry["settings"]["checks"][number]

export interface CheckResult {
  ok: boolean
  ms: number
  /** Why it failed: "HTTP 503", "timeout after 10 s", "connection failed". */
  reason?: string
}

interface CheckState {
  state: "unknown" | "up" | "down"
  failuresInARow: number
  successesInARow: number
  /** When it went down, epoch ms. */
  since?: number
}

/** One HTTP check: a 2xx or 3xx in time is up. Redirects are not followed: the first answer counts. */
export async function runCheck(fetcher: typeof fetch, url: string, timeoutMs: number, now: () => number): Promise<CheckResult> {
  const start = now()
  try {
    const response = await fetcher(url, { method: "GET", redirect: "manual", headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) })
    await response.body?.cancel().catch(() => {})
    const ms = Math.max(0, Math.round(now() - start))
    return response.status >= 200 && response.status < 400 ? { ok: true, ms } : { ok: false, ms, reason: `HTTP ${response.status}` }
  } catch (error) {
    const ms = Math.max(0, Math.round(now() - start))
    const name = error instanceof Error ? error.name : ""
    return { ok: false, ms, reason: name === "TimeoutError" || name === "AbortError" ? `timeout after ${Math.round(timeoutMs / 1000)} s` : "connection failed" }
  }
}

/**
 * The next state of one check, and the message to post, if any. Pure, so the
 * thresholds are tested without a clock.
 *
 * Only changes are posted: down after `failuresBeforeDown` failures in a row,
 * up after `successesBeforeUp` successes in a row. A site that is up when the
 * bot starts is not announced; a site that is down when it starts is.
 */
export function transition(
  before: CheckState,
  result: CheckResult,
  check: Check,
  now: number,
): { after: CheckState; message?: string } {
  const failures = result.ok ? 0 : before.failuresInARow + 1
  const successes = result.ok ? before.successesInARow + 1 : 0
  const base = { ...before, failuresInARow: failures, successesInARow: successes }
  if (!result.ok && before.state !== "down" && failures >= check.failuresBeforeDown) {
    return {
      after: { ...base, state: "down", since: now },
      message: `Down: ${check.name} (${check.url}). ${result.reason ?? "failed"}, ${failures} failed checks in a row.`,
    }
  }
  if (result.ok && before.state === "down" && successes >= check.successesBeforeUp) {
    const duration = before.since === undefined ? "" : ` Down for ${readableDuration(now - before.since)}.`
    const { since: _, ...withoutSince } = base
    return { after: { ...withoutSince, state: "up" }, message: `Up again: ${check.name} (${check.url}). Response in ${result.ms} ms.${duration}` }
  }
  if (result.ok && before.state === "unknown") return { after: { ...base, state: "up" } }
  return { after: base }
}

export function readableDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export function startUptime(ctx: PluginContext<UptimeEntry>, firstDelayMs = 0): RunningPlugin {
  const loops = ctx.entry.settings.checks.map((check, index) => {
    const key = `check:${check.url}`
    return repeatEvery(ctx.clock, firstDelayMs + index * 1_000, async () => {
      const result = await runCheck(ctx.fetch, check.url, check.timeoutMs, ctx.now)
      const before = ctx.state.get<CheckState>(key) ?? { state: "unknown", failuresInARow: 0, successesInARow: 0 }
      const { after, message } = transition(before, result, check, ctx.now())
      ctx.state.set(key, after)
      if (message) await ctx.post(message)
      return check.intervalSeconds * 1000
    })
  })
  return {
    async stop() {
      await Promise.all(loops.map((loop) => loop.stop()))
    },
  }
}
