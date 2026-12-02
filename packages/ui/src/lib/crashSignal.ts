import { onStartupProgress, retainedLiveBytes, startupProgress, STARTUP_STEPS, type StartupStep } from "@enclave/client-core"
import { CABECALHO_DO_SINAL, type CorpoDoBug } from "@enclave/protocol"
import type { EnclaveBridge } from "../bridge.js"
import { diagnosticsSnapshot } from "./diagnostics.js"
import { componentNames, stackMinificada } from "./falhas.js"
import { reportLog } from "./reportLog.js"
import { VERSAO_DA_APP } from "./versao.js"

/**
 * The automatic crash signal (23/11/2026): proof of crashes with nobody doing
 * anything.
 *
 * The crash card (Error 901) keeps its cause in the log, and that leaves the
 * device only when the person presses "Report a bug". Nobody does. And a phone
 * that ends a tab for memory reloads the page with no card and no line at all.
 *
 * Two sources, both sent at the NEXT start, once the vault is open and the
 * session is online, as ONE signed request to the bug route with "contact" off
 * (the server then stores no address):
 *
 * - `unclean-exit`: a mark written at start and cleared on `pagehide`. A mark
 *   found at start means the last page of this tab died. Dead while visible is
 *   a crash; dead while hidden is the system, counted apart. In a browser the
 *   mark lives in session storage, one per tab (1.3.32): in local storage, a
 *   tab that opened read the mark of another tab that was still alive.
 * - `auto-reload`: only the loop breaker (`reloadPage.ts`). A reload the app
 *   decides (another tab took over, "cedido") is a clean end, like any other.
 * - `screen-crash`: the crash card was shown (`ErrorBoundary`).
 *
 * **What travels is a closed list**, never a cleaned copy of free text: the
 * version, the source, the platform class, the boundary, the error NAME, up to six `file:line:col`
 * frames, up to four component names, the phase, and counts. The error message
 * goes only when it holds one of a few fixed engine phrases, and then only the
 * phrase. No message text, no address, no channel id. The setting shows the last
 * signal word for word, and switches it off.
 *
 * Every storage access is guarded: a page with storage blocked has no mark and
 * no signal, and never a second failure.
 */

export type ExitPhase = "unlock" | "seed" | "connect" | "catch-up" | "idle"
/** `start-loop`: the host showed the loop card instead of starting (`noteStart`). */
export type SignalSource = "screen-crash" | "unclean-exit" | "auto-reload" | "start-loop"
const SOURCES: readonly SignalSource[] = ["screen-crash", "unclean-exit", "auto-reload", "start-loop"]

/**
 * Why the page reloaded itself, a closed list (`lib/reloadPage.ts`). An
 * automatic reload is the app's own decision; the others follow a tap.
 */
export const AUTOMATIC_RELOADS = [
  "outro-dono",
  "cedido",
  "espera-ao-retomar",
  "retomar-falhou",
  "retomar-sem-ponte",
  "retomar-recusado",
  "removed-device",
  // The server takes no app this old (1.4.0 launch): the page reloads into the new version.
  "app-out-of-date",
] as const
export const USER_RELOADS = [
  "user-button",
  "update-banner",
  "update-button",
  "outro-escritor-banner",
  "outro-separador",
  "crash-card",
  "splash-button",
  "account-switch",
  "merge-accounts",
  "delete-account",
  "loop-card",
] as const
export type AutomaticReload = (typeof AUTOMATIC_RELOADS)[number]
export type ReloadReason = AutomaticReload | (typeof USER_RELOADS)[number]
const RELOAD_REASONS: readonly string[] = [...AUTOMATIC_RELOADS, ...USER_RELOADS]
export const isAutomaticReload = (reason: string): reason is AutomaticReload => (AUTOMATIC_RELOADS as readonly string[]).includes(reason)
/**
 * The automatic reloads the loop breaker counts (`reloadPage`). Not "cedido": a
 * tab gives way only after a tap in another tab ("Use this tab", or "Use it
 * anyway"), so a handoff is never a loop on its own. It counted until 1.3.33,
 * in local storage shared by the tabs, and four handoffs in two minutes showed
 * Error 145 (26/11/2026).
 */
export const countsTowardLoop = (reason: string): reason is AutomaticReload => isAutomaticReload(reason) && reason !== "cedido"
export type CrashBoundary = "outer" | "inner"
/** A coarse class of the device: never the user agent, never an OS or version. */
export type DevicePlatform = "phone" | "desktop" | "app"

/** Why a profile was sent, as the session counts it (`ProfileSendStats` of the client core). */
export const PROFILE_SEND_REASONS = ["joined", "changed", "newcomer", "request", "repair"] as const
export type ProfileSendReason = (typeof PROFILE_SEND_REASONS)[number]
/** Whole profiles this page sent, by reason: frames and ciphertext bytes. Only the reasons with a send. */
export type ProfileCounts = Partial<Record<ProfileSendReason, { count: number; bytes: number }>>

export interface SignalCounters {
  channels?: number
  /** Entries in memory (messages and state of all channels). */
  entries?: number
  /**
   * Profiles this page sent, by reason, with their bytes, over all of its
   * connections (the session's counts start again at each `connect()`). Only
   * when the session counts them.
   */
  profilesSent?: ProfileCounts
  /** Reads of the web bridge that failed and fell back to a default, by name. */
  failedReads?: Record<string, number>
  /** The vault file, rounded to MB (0 below half a MB). Only once it was read or written. */
  vaultMB?: number
  /** Live frames the session holds out of order (`#bytesRetidos`), rounded to MB. Only with a session. */
  retainedLiveMB?: number
  /** Pages that died on screen in the same phase in the death window (`DEATH_WINDOW_MS`), this one included. Only when more than one. */
  deathsInWindow?: number
  /** The last startup step this page reached (`STARTUP_STEPS` of the client core). */
  step?: StartupStep
}

export interface CrashSignal {
  signal: 1
  version: string
  source: SignalSource
  phase: ExitPhase
  platform?: DevicePlatform
  /** `unclean-exit` only: the page was on screen when it died. */
  visible?: boolean
  /** `screen-crash` only. */
  boundary?: CrashBoundary
  /** `auto-reload` only: one of `AUTOMATIC_RELOADS`. */
  reason?: AutomaticReload
  /** The error's name, `TypeError`. */
  error?: string
  /** One of `ENGINE_PHRASES`, when the message holds it. */
  phrase?: string
  /** The number of a minified React error (`#185`): a fixed code, never text. */
  reactCode?: number
  frames?: string[]
  components?: string[]
  counters: SignalCounters
}

/**
 * Fixed phrases of the JavaScript engines and React. They say what broke and
 * never carry what a person wrote: a message that contains one sends only it.
 */
export const ENGINE_PHRASES = [
  "Maximum call stack size exceeded",
  "too much recursion",
  "Maximum update depth exceeded",
  "Too many re-renders",
  "Rendered more hooks than during the previous render",
  "Rendered fewer hooks than expected",
  "Minified React error",
  "Cannot read properties of undefined",
  "Cannot read properties of null",
  "Cannot set properties of undefined",
  "Cannot set properties of null",
  "undefined is not an object",
  "null is not an object",
  "can't access property",
  "is not a function",
  "is not iterable",
  "is not defined",
  "Invalid array length",
  "Invalid string length",
  "Invalid time value",
  "out of memory",
  "Out of memory",
  "Array buffer allocation failed",
  "The quota has been exceeded",
  "Failed to fetch dynamically imported module",
  "Importing a module script failed",
] as const

/** The first line of the bug description: the operator tells a signal from a person's report. */
export const SIGNAL_HEADING = CABECALHO_DO_SINAL

export const SIGNALS_PER_DAY = 3
const DAY_MS = 24 * 3_600_000
const FRAMES_MAX = 6
const COMPONENTS_MAX = 4
const FAILED_READS_MAX = 8
/** How often the counts in the mark are refreshed while the page lives. */
const COUNTERS_EVERY_MS = 30_000

const KEY_MARK = "orwell.exitMark"
const KEY_PENDING = "orwell.crashSignal.pending"
const KEY_SENT = "orwell.crashSignal.sent"
const KEY_OFF = "orwell.crashSignal.off"
const KEY_LAST = "orwell.crashSignal.last"
/** When pages died on screen, for the start-up loop (`noteStart`). */
const KEY_DEATHS = "orwell.startLoop.deaths"
const KEY_AUTO_RELOADS = "orwell.reloads.automatic"
/** The loop window and how many events it holds before the next one is stopped. Shared with `reloadPage.ts`. */
export const LOOP_WINDOW_MS = 120_000
export const LOOP_MAX = 3
/**
 * The window of the start-up loop (A-094): a phone cycle (bundle, vault, seed,
 * connect, some seconds alive, the system's error page and a tap) often takes
 * more than 40 s, and two minutes held at most three of them.
 */
export const DEATH_WINDOW_MS = 10 * 60_000
/** Deaths on screen in the same phase, inside `DEATH_WINDOW_MS`, that make a start-up loop. */
export const DEATHS_MAX = 3
/** A page that lives this long in `idle` clears the deaths: it survived (A-094). */
export const HEALTHY_IDLE_MS = 5 * 60_000

const PHASES: readonly ExitPhase[] = ["unlock", "seed", "connect", "catch-up", "idle"]
const PLATFORMS: readonly DevicePlatform[] = ["phone", "desktop", "app"]
const NAME = /^[A-Za-z][A-Za-z0-9_$]{0,39}$/
const FRAME = /^[\w.-]{1,80}:\d{1,7}:\d{1,7}$/
const SLUG = /^[A-Za-z][A-Za-z0-9._-]{0,47}$/

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    storage()?.setItem(key, value)
  } catch {
    // Storage full or blocked: no mark, no signal, never a second failure.
  }
}

function remove(key: string): void {
  try {
    storage()?.removeItem(key)
  } catch {
    // As above.
  }
}

/**
 * Where the mark lives. In a browser, session storage: one per tab, kept across
 * a reload, a crash reload and a session restore of the same tab, and never seen
 * by another tab. In the desktop app, local storage: one window, and its session
 * storage does not survive a restart of the app.
 */
function markStorage(): Storage | null {
  try {
    if (isApp()) return storage()
    return typeof sessionStorage === "undefined" ? null : sessionStorage
  } catch {
    return null
  }
}

function isApp(): boolean {
  try {
    return hostKind === "electron" || (typeof navigator !== "undefined" && /\bElectron\//.test(navigator.userAgent ?? ""))
  } catch {
    return false
  }
}

function readJson(key: string, from: () => Storage | null = storage): unknown {
  let text: string | null = null
  try {
    text = from()?.getItem(key) ?? null
  } catch {
    text = null
  }
  if (text === null) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1e12 ? value : undefined

// ------------------------------------------------------------------ counters

let counterSource: (() => { channels?: number; entries?: number }) | null = null
let profileStats: (() => unknown) | null = null

/** The App says where the counts live. Called once; the function runs on each refresh of the mark. */
export function setCounterSource(source: (() => { channels?: number; entries?: number }) | null): void {
  counterSource = source
}

/** The session's profile counts, when the session has them (`profileSendStats`). Optional by design. */
export function setProfileStatsSource(source: (() => unknown) | null): void {
  profileStats = source
  profilesCarried = {}
  profilesLast = null
}

/**
 * The counts of the connections before the current one. The session's
 * `profileSendStats()` covers one connection: `connect()` starts it again, with
 * a new `since`. Each read that sees a new `since` carries the last counts seen
 * here, so a page that sent a burst and then reconnected still says so.
 */
let profilesCarried: ProfileCounts = {}
let profilesLast: { since: number; byReason: ProfileCounts } | null = null

/** Only the known reasons, each with a whole `count` and `bytes`, and only with a send. Anything else is dropped. */
export function sanitizeProfileCounts(raw: unknown): ProfileCounts | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const out: ProfileCounts = {}
  for (const reason of PROFILE_SEND_REASONS) {
    const entry = Object.hasOwn(raw, reason) ? (raw as Record<string, unknown>)[reason] : undefined
    if (!entry || typeof entry !== "object") continue
    const sends = count((entry as { count?: unknown }).count)
    const bytes = count((entry as { bytes?: unknown }).bytes)
    if (sends !== undefined && bytes !== undefined && sends > 0) out[reason] = { count: sends, bytes }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** The session's shape, `{ since, byReason: { joined: { count, bytes }, ... } }`, or `null`. */
export function readSessionProfileStats(raw: unknown): { since: number; byReason: ProfileCounts } | null {
  if (!raw || typeof raw !== "object" || typeof (raw as PromiseLike<unknown>).then === "function") return null
  const { since, byReason } = raw as { since?: unknown; byReason?: unknown }
  if (typeof since !== "number" || !Number.isFinite(since)) return null
  return { since, byReason: sanitizeProfileCounts(byReason) ?? {} }
}

function addCounts(a: ProfileCounts, b: ProfileCounts): ProfileCounts {
  const out: ProfileCounts = { ...a }
  for (const reason of PROFILE_SEND_REASONS) {
    const extra = b[reason]
    if (!extra) continue
    const base = out[reason]
    out[reason] = { count: (base?.count ?? 0) + extra.count, bytes: (base?.bytes ?? 0) + extra.bytes }
  }
  return out
}

/** A count that went down under the same `since` is a new connection too. */
function wentDown(before: ProfileCounts, after: ProfileCounts): boolean {
  return PROFILE_SEND_REASONS.some((reason) => (after[reason]?.count ?? 0) < (before[reason]?.count ?? 0))
}

/** This page's profile counts over all its connections. Never throws. */
export function pageProfileCounts(): ProfileCounts | undefined {
  try {
    const now = readSessionProfileStats(profileStats?.())
    if (now) {
      if (profilesLast && (now.since !== profilesLast.since || wentDown(profilesLast.byReason, now.byReason))) {
        profilesCarried = addCounts(profilesCarried, profilesLast.byReason)
      }
      profilesLast = now
    }
  } catch {
    // A count is help, not a reason to fail.
  }
  return sanitizeProfileCounts(addCounts(profilesCarried, profilesLast?.byReason ?? {}))
}

// ------------------------------------------------------------------ platform

let hostKind: string | undefined

/** What the bridge says this host is (`bugs.plataforma`): `electron` is the app. */
export function setHostKind(kind: string | undefined): void {
  hostKind = kind
}

export interface PlatformInputs {
  /** The desktop app (Electron). */
  app: boolean
  /** A touch screen (touch points or a coarse pointer). */
  touch: boolean
  /** The short side of the screen is a phone's. */
  narrow: boolean
  /** The browser says it is a mobile one (`userAgentData.mobile`, or the mobile class of the user agent). */
  mobile: boolean
}

/** The coarse class: the app, a phone (a mobile browser, or touch on a narrow screen), or a desktop. */
export function platformOf({ app, touch, narrow, mobile }: PlatformInputs): DevicePlatform {
  if (app) return "app"
  return mobile || (touch && narrow) ? "phone" : "desktop"
}

/** Read from the page. Only the class leaves this function, never the user agent. */
export function currentPlatform(): DevicePlatform {
  try {
    const nav = typeof navigator === "undefined" ? undefined : navigator
    const agent = nav?.userAgent ?? ""
    const shortSide = typeof screen === "undefined" ? Infinity : Math.min(screen.width || Infinity, screen.height || Infinity)
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
    return platformOf({
      app: hostKind === "electron" || /\bElectron\//.test(agent),
      touch: (nav?.maxTouchPoints ?? 0) > 0 || coarse,
      narrow: shortSide < 600,
      mobile: (nav as { userAgentData?: { mobile?: boolean } } | undefined)?.userAgentData?.mobile === true || /Mobi|iPhone|iPod|Android.+Mobile/.test(agent),
    })
  } catch {
    return "desktop"
  }
}

/** `read-failed <name>` lines of the report log, by name. Absent when there are none. */
export function failedReadsFromLog(lines: readonly string[]): Record<string, number> | undefined {
  const out: Record<string, number> = {}
  for (const line of lines) {
    const name = /\bread-failed ([A-Za-z][A-Za-z0-9._-]{0,47})(?=\s|$)/.exec(line)?.[1]
    if (!name) continue
    if (!(name in out) && Object.keys(out).length >= FAILED_READS_MAX) continue
    out[name] = (out[name] ?? 0) + Number(/ x(\d{1,6})$/.exec(line)?.[1] ?? 1)
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** The counts now. Never throws. */
export function snapshotCounters(): SignalCounters {
  const counters: SignalCounters = {}
  try {
    const own = counterSource?.()
    if (count(own?.channels) !== undefined) counters.channels = own!.channels!
    if (count(own?.entries) !== undefined) counters.entries = own!.entries!
  } catch {
    // A count is help, not a reason to fail.
  }
  const profiles = pageProfileCounts()
  if (profiles) counters.profilesSent = profiles
  try {
    const { step, vaultBytes } = startupProgress()
    if (count(vaultBytes) !== undefined) counters.vaultMB = Math.round(vaultBytes! / 1_048_576)
    if (step) counters.step = step
    const retained = retainedLiveBytes()
    if (count(retained) !== undefined) counters.retainedLiveMB = Math.round(retained! / 1_048_576)
  } catch {
    // As below.
  }
  try {
    const reads = failedReadsFromLog(reportLog(diagnosticsSnapshot()))
    if (reads) counters.failedReads = reads
  } catch {
    // As above.
  }
  return counters
}

// ----------------------------------------------------------------- exit mark

interface ExitMark {
  v: 1
  build: string
  at: number
  phase: ExitPhase
  platform: DevicePlatform
  visible: boolean
  counters: SignalCounters
  /** This page reloads itself, and why. An automatic one survives `pagehide`. */
  reload?: ReloadReason
  /** The crash card showed on this page: its end counts as a death, whatever ended it (A-148). */
  crash?: true
}

let phase: ExitPhase = "unlock"
let marking = false
let stopMarking: (() => void) | null = null
/** `pagehide` ran and no `pageshow` from the back-forward cache came after: the page has ended, nothing writes the mark again. */
let ended = false
/** What this page found at start and has not sent yet: one signal per start. */
let toSend: CrashSignal | null = null
let attempted = false
/** The reload this page asked for, kept in every mark it writes after. */
let reloadAsked: ReloadReason | null = null
/** `noteStart` ran on this page, with this answer. */
let startNoted: { loop: boolean } | null = null
/** The crash card showed on this page. See `ExitMark.crash`. */
let crashShown = false
/** Clears the deaths once the page lived `HEALTHY_IDLE_MS` in idle. */
let healthyTimer: ReturnType<typeof setTimeout> | undefined

function isVisible(): boolean {
  try {
    return typeof document === "undefined" || document.visibilityState !== "hidden"
  } catch {
    return true
  }
}

function writeMark(now = Date.now(), force = false, visible = isVisible()): void {
  if ((!marking || ended) && !force) return
  const mark: ExitMark = { v: 1, build: VERSAO_DA_APP, at: now, phase, platform: currentPlatform(), visible, counters: snapshotCounters() }
  if (reloadAsked) mark.reload = reloadAsked
  if (crashShown) mark.crash = true
  try {
    markStorage()?.setItem(KEY_MARK, JSON.stringify(mark))
  } catch {
    // As `write`.
  }
}

function removeMark(): void {
  try {
    markStorage()?.removeItem(KEY_MARK)
  } catch {
    // As `remove`.
  }
}

/**
 * The page is about to reload itself (`reloadPage`): the reason goes into the
 * mark, also on a page that has not started marking yet (the web host reloads
 * before the App exists). Every reason is a clean end (1.3.32): a mark with a
 * reload is never sent, even when `pagehide` did not come.
 */
export function recordReload(reason: ReloadReason): void {
  if (!RELOAD_REASONS.includes(reason)) return
  reloadAsked = reason
  writeMark(Date.now(), true)
}

/**
 * The loop breaker stopped an automatic reload (`reloadPage`): the one
 * `auto-reload` signal, kept for the next start. A crash card already waiting
 * is the richer one and stays.
 */
export function recordReloadLoop(reason: AutomaticReload): void {
  try {
    if (!isAutomaticReload(reason)) return
    if (cleanSignal(readJson(KEY_PENDING))?.source === "screen-crash") return
    const signal: CrashSignal = {
      signal: 1,
      version: VERSAO_DA_APP.slice(0, 32),
      source: "auto-reload",
      reason,
      phase,
      platform: currentPlatform(),
      visible: isVisible(),
      counters: snapshotCounters(),
    }
    write(KEY_PENDING, JSON.stringify(signal))
  } catch {
    // The signal is help, not a second failure.
  }
}

function readTimes(key: string, now: number): number[] {
  const raw = readJson(key)
  return Array.isArray(raw) ? raw.filter((t): t is number => typeof t === "number" && t <= now && now - t < LOOP_WINDOW_MS) : []
}

/** The automatic reloads of the last two minutes, kept in local storage. For `reloadPage`. */
export function recentAutomaticReloads(now = Date.now()): number[] {
  return readTimes(KEY_AUTO_RELOADS, now)
}

export function noteAutomaticReload(now = Date.now()): void {
  write(KEY_AUTO_RELOADS, JSON.stringify([...recentAutomaticReloads(now), now]))
}

/**
 * The person asked to start again: the automatic reload count starts from zero.
 * The deaths on screen stay: only a page that lives in idle clears them (A-094).
 */
export function clearLoopHistory(): void {
  remove(KEY_AUTO_RELOADS)
}

/** A death on screen: when, and in which phase. */
interface Death {
  at: number
  phase: ExitPhase
}

function readDeaths(now: number): Death[] {
  const raw = readJson(KEY_DEATHS)
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (d): d is Death =>
      !!d && typeof d === "object" && typeof d.at === "number" && d.at <= now && now - d.at < DEATH_WINDOW_MS && PHASES.includes(d.phase),
  )
}

/**
 * Once per page, before any heavy work: did the last page die on screen (an
 * unclean-exit mark, visible, with no reload asked, or a page that showed the
 * crash card)? Such deaths are kept for ten minutes with their phase; the third
 * in the same phase in that window is a start-up loop, and the host shows the
 * loop card instead of connecting. Reads the mark without taking it:
 * `startExitMark` still sends it.
 */
export function noteStart(now = Date.now()): { loop: boolean } {
  if (startNoted) return startNoted
  const mark = readMark()
  const all = readDeaths(now)
  const died = mark !== null && mark.visible && (!mark.reload || mark.crash === true)
  if (died) {
    all.push({ at: now, phase: mark.phase })
    write(KEY_DEATHS, JSON.stringify(all))
  }
  const deaths = died ? all.filter((d) => d.phase === mark.phase) : []
  deathsInWindow = deaths.length > 1 ? deaths.length : undefined
  startNoted = { loop: died && deaths.length >= DEATHS_MAX }
  // The loop card shows and the App never mounts: the signal waits now, before
  // the card's Reload overwrites the mark. A crash card already waiting stays.
  if (startNoted.loop && mark) {
    try {
      if (cleanSignal(readJson(KEY_PENDING))?.source !== "screen-crash") {
        const signal: CrashSignal = {
          signal: 1,
          version: mark.build.slice(0, 32),
          source: "start-loop",
          phase: mark.phase,
          platform: mark.platform,
          visible: true,
          counters: { ...mark.counters, deathsInWindow: deaths.length },
        }
        write(KEY_PENDING, JSON.stringify(signal))
      }
    } catch {
      // The signal is help, not a second failure.
    }
  }
  return startNoted
}

/** Deaths on screen in the window at this start, when more than one (`noteStart`). */
let deathsInWindow: number | undefined

function readMark(): ExitMark | null {
  const raw = readJson(KEY_MARK, markStorage) as Partial<ExitMark> | null
  if (!raw || raw.v !== 1 || typeof raw.at !== "number" || !PHASES.includes(raw.phase as ExitPhase)) return null
  return {
    v: 1,
    build: typeof raw.build === "string" ? raw.build : "?",
    at: raw.at,
    phase: raw.phase as ExitPhase,
    platform: PLATFORMS.includes(raw.platform as DevicePlatform) ? (raw.platform as DevicePlatform) : currentPlatform(),
    visible: raw.visible !== false,
    counters: cleanCounters(raw.counters),
    ...(typeof raw.reload === "string" && RELOAD_REASONS.includes(raw.reload) ? { reload: raw.reload } : {}),
    ...(raw.crash === true ? { crash: true as const } : {}),
  }
}

/** Counters read back from storage pass the same filter as when they were made. */
function cleanCounters(raw: unknown): SignalCounters {
  const out: SignalCounters = {}
  if (!raw || typeof raw !== "object") return out
  const r = raw as Record<string, unknown>
  if (count(r.channels) !== undefined) out.channels = count(r.channels)!
  if (count(r.entries) !== undefined) out.entries = count(r.entries)!
  const profiles = sanitizeProfileCounts(r.profilesSent)
  if (profiles) out.profilesSent = profiles
  if (r.failedReads && typeof r.failedReads === "object") {
    const reads: Record<string, number> = {}
    for (const [name, n] of Object.entries(r.failedReads as object).slice(0, FAILED_READS_MAX)) {
      if (SLUG.test(name) && count(n) !== undefined) reads[name] = count(n)!
    }
    if (Object.keys(reads).length > 0) out.failedReads = reads
  }
  if (count(r.vaultMB) !== undefined && (r.vaultMB as number) <= 100_000) out.vaultMB = r.vaultMB as number
  if (count(r.retainedLiveMB) !== undefined && (r.retainedLiveMB as number) <= 100_000) out.retainedLiveMB = r.retainedLiveMB as number
  if (count(r.deathsInWindow) !== undefined && (r.deathsInWindow as number) <= 1_000) out.deathsInWindow = r.deathsInWindow as number
  if (typeof r.step === "string" && (STARTUP_STEPS as readonly string[]).includes(r.step)) out.step = r.step as StartupStep
  return out
}

/** The phase of the page, for the mark and for a crash. Writes the mark when it changes. */
export function setExitPhase(next: ExitPhase): void {
  if (next === phase) return
  phase = next
  writeMark()
  clearTimeout(healthyTimer)
  healthyTimer = undefined
  if (next === "idle" && marking) {
    healthyTimer = setTimeout(() => {
      healthyTimer = undefined
      if (phase === "idle" && !ended && !crashShown) remove(KEY_DEATHS)
    }, HEALTHY_IDLE_MS)
  }
}

/**
 * A catch-up page arrived (`useExitPhase`): write the mark again, so a page that
 * dies between two 30 s refreshes keeps the counts of its last page. At most
 * once a second: a burst of pages writes the mark once.
 */
let lastRefresh = 0
export function refreshExitMark(now = Date.now()): void {
  if (now - lastRefresh < 1_000) return
  lastRefresh = now
  writeMark(now)
}

export function currentExitPhase(): ExitPhase {
  return phase
}

/**
 * The connection is leaving "online": write the mark now, so it holds the
 * profile counts of this connection before the next `connect()` starts them again.
 */
export function captureBeforeReconnect(): void {
  writeMark()
}

/**
 * Once per page, at start: what the last page left (a mark, a crash card) becomes
 * the signal to send, and this page writes its own mark. Returns how to stop
 * (for tests).
 */
export function startExitMark(target: Window = window): () => void {
  if (stopMarking) return stopMarking
  noteStart()
  const pending = cleanSignal(readJson(KEY_PENDING))
  const found = readMark()
  // 1.3.30 and 1.3.31 kept the mark in local storage, shared by every tab: in a
  // browser that one is not this tab's, and it goes.
  if (!isApp()) remove(KEY_MARK)
  // A reload, any reason, is a clean end, even if the mark stayed. So is a tab the
  // browser discarded while hidden (`document.wasDiscarded`): the browser chose
  // to free it. A page that died on screen is never a discard, and still goes.
  const mark = !found || found.reload || (!found.visible && wasDiscarded()) ? null : found
  remove(KEY_PENDING)
  // A crash card is the richer of the two: when both are there, it goes. Any
  // other signal still waiting is older than the mark, which then goes instead.
  const fromMark: CrashSignal | null =
    mark
      ? {
          signal: 1,
          version: mark.build.slice(0, 32),
          source: "unclean-exit",
          phase: mark.phase,
          platform: mark.platform,
          visible: mark.visible,
          counters: deathsInWindow ? { ...mark.counters, deathsInWindow } : mark.counters,
        }
      : null
  toSend = pending?.source === "screen-crash" ? pending : (fromMark ?? pending)
  if (toSend) write(KEY_PENDING, JSON.stringify(toSend))

  marking = true
  ended = false
  phase = "unlock"
  reloadAsked = null
  writeMark()
  const onVisibility = (): void => writeMark()
  // A clean end: the page is leaving on purpose (reload, close, navigation, the
  // back-forward cache). Nothing writes the mark after it: the browser fires
  // `visibilitychange` to hidden after `pagehide`, and a timer can still run.
  //
  // Except the back-forward cache without a reload (`persisted`): iOS does this on
  // every screen lock and app switch, and can kill the frozen page later to free
  // memory. That page has not ended, so it keeps a hidden mark: a kill while
  // frozen then reports as a hidden death. A `pageshow` writes it again.
  const onPageHide = (event: Event): void => {
    ended = true
    // A page that showed the crash card keeps its mark, reload or not: the next start counts it (A-148).
    if (crashShown) writeMark(Date.now(), true, true)
    else if ((event as PageTransitionEvent).persisted === true && !reloadAsked) writeMark(Date.now(), true, false)
    else removeMark()
  }
  // Back from the back-forward cache: the page lives again.
  const onPageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted) return
    ended = false
    writeMark()
  }
  target.addEventListener("visibilitychange", onVisibility)
  target.addEventListener("pagehide", onPageHide)
  target.addEventListener("pageshow", onPageShow as EventListener)
  const refresh = setInterval(() => writeMark(), COUNTERS_EVERY_MS)
  // Each new startup step refreshes the mark: a death during the opening names its step.
  onStartupProgress(() => writeMark())
  stopMarking = () => {
    onStartupProgress(null)
    target.removeEventListener("visibilitychange", onVisibility)
    target.removeEventListener("pagehide", onPageHide)
    target.removeEventListener("pageshow", onPageShow as EventListener)
    clearInterval(refresh)
    marking = false
    stopMarking = null
  }
  return stopMarking
}

function wasDiscarded(): boolean {
  try {
    return typeof document !== "undefined" && (document as { wasDiscarded?: boolean }).wasDiscarded === true
  } catch {
    return false
  }
}

// -------------------------------------------------------------- screen crash

/** The phrase of `ENGINE_PHRASES` the message holds, or nothing. */
export function enginePhrase(message: string): string | undefined {
  return ENGINE_PHRASES.find((phrase) => message.includes(phrase))
}

/** A React error code: a whole number of one to four digits. */
const eCodigoDoReact = (valor: unknown): valor is number =>
  typeof valor === "number" && Number.isInteger(valor) && valor > 0 && valor < 10_000

/**
 * The number of a minified React error, or nothing. Error 901 in the field was
 * React error 185, and the phrase alone did not say it (audit A-026).
 */
export function codigoDoReact(message: string): number | undefined {
  const achado = /Minified React error #(\d{1,4})\b/.exec(message)
  const codigo = achado ? Number(achado[1]) : undefined
  return eCodigoDoReact(codigo) ? codigo : undefined
}

/**
 * The crash card was shown: keep the signal for the next start. Never throws:
 * this runs while something else already failed.
 */
export function recordScreenCrash(boundary: CrashBoundary, error: unknown, componentStack?: string | null): void {
  try {
    const asError = error instanceof Error ? error : null
    const message = asError ? asError.message : typeof error === "string" ? error : ""
    // V8 puts the message on the first line of the stack: out before reading frames.
    const stack = asError?.stack && message ? asError.stack.split(message).join("") : asError?.stack
    const frames = stackMinificada(stack)
      .split(" < ")
      .filter((frame) => FRAME.test(frame))
      .slice(0, FRAMES_MAX)
    const components = componentNames(componentStack)
      .split(">")
      .filter((name) => NAME.test(name))
      .slice(0, COMPONENTS_MAX)
    const name = asError && NAME.test(asError.name) ? asError.name : typeof error
    const signal: CrashSignal = {
      signal: 1,
      version: VERSAO_DA_APP.slice(0, 32),
      source: "screen-crash",
      phase,
      platform: currentPlatform(),
      boundary,
      error: NAME.test(name) ? name : "unknown",
      counters: snapshotCounters(),
    }
    const phrase = enginePhrase(message)
    if (phrase) signal.phrase = phrase
    const reactCode = codigoDoReact(message)
    if (reactCode !== undefined) signal.reactCode = reactCode
    if (frames.length > 0) signal.frames = frames
    if (components.length > 0) signal.components = components
    write(KEY_PENDING, JSON.stringify(signal))
    crashShown = true
    writeMark(Date.now(), true, true)
  } catch {
    // The signal is help, not a second failure.
  }
}

/** A signal read from storage, rebuilt field by field from the closed list. `null` if it is not one. */
function cleanSignal(raw: unknown): CrashSignal | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (r.signal !== 1 || !SOURCES.includes(r.source as SignalSource) || !PHASES.includes(r.phase as ExitPhase)) return null
  const signal: CrashSignal = {
    signal: 1,
    version: typeof r.version === "string" && /^[\w.+-]{1,32}$/.test(r.version) ? r.version : "?",
    source: r.source as SignalSource,
    phase: r.phase as ExitPhase,
    counters: cleanCounters(r.counters),
  }
  if (PLATFORMS.includes(r.platform as DevicePlatform)) signal.platform = r.platform as DevicePlatform
  if (typeof r.visible === "boolean") signal.visible = r.visible
  if (r.source === "auto-reload") {
    if (typeof r.reason !== "string" || !isAutomaticReload(r.reason)) return null
    signal.reason = r.reason
  }
  if (r.boundary === "outer" || r.boundary === "inner") signal.boundary = r.boundary
  if (typeof r.error === "string" && NAME.test(r.error)) signal.error = r.error
  if (typeof r.phrase === "string" && (ENGINE_PHRASES as readonly string[]).includes(r.phrase)) signal.phrase = r.phrase
  if (eCodigoDoReact(r.reactCode)) signal.reactCode = r.reactCode
  if (Array.isArray(r.frames)) {
    const frames = r.frames.filter((f): f is string => typeof f === "string" && FRAME.test(f)).slice(0, FRAMES_MAX)
    if (frames.length > 0) signal.frames = frames
  }
  if (Array.isArray(r.components)) {
    const components = r.components.filter((c): c is string => typeof c === "string" && NAME.test(c)).slice(0, COMPONENTS_MAX)
    if (components.length > 0) signal.components = components
  }
  return signal
}

// -------------------------------------------------------------------- sending

/** The same crash counts once a day. */
export function crashKey(signal: CrashSignal): string {
  return signal.source === "screen-crash"
    ? `screen-crash|${signal.boundary ?? "?"}|${signal.error ?? "?"}|${signal.frames?.[0] ?? "?"}`
    : signal.source === "auto-reload"
      ? `auto-reload|${signal.reason ?? "?"}`
      : signal.source === "start-loop"
        ? `start-loop|${signal.phase}`
        : `unclean-exit|${signal.visible ? "visible" : "hidden"}|${signal.phase}`
}

/** The description the request carries, exactly as the setting shows it. */
export function signalText(signal: CrashSignal): string {
  return `${SIGNAL_HEADING}\n${JSON.stringify(signal)}`
}

/** The body of the signed request: no free text, contact off. */
export function signalBody(signal: CrashSignal): CorpoDoBug {
  return { v: 1, descricao: signalText(signal), contacto: false }
}

export function crashSignalOn(): boolean {
  return read(KEY_OFF) !== "1"
}

/** The setting. Off also drops what waits to be sent. */
export function setCrashSignalOn(on: boolean): void {
  if (on) remove(KEY_OFF)
  else {
    write(KEY_OFF, "1")
    remove(KEY_PENDING)
    toSend = null
  }
}

/** The last signal this device sent, word for word, and when. */
export function lastSignalSent(): { at: number; text: string } | null {
  const raw = readJson(KEY_LAST) as { at?: unknown; text?: unknown } | null
  return raw && typeof raw.at === "number" && typeof raw.text === "string" ? { at: raw.at, text: raw.text } : null
}

function sentToday(now: number): { key: string; at: number }[] {
  const raw = readJson(KEY_SENT)
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (item): item is { key: string; at: number } =>
      !!item && typeof item.key === "string" && typeof item.at === "number" && now - item.at < DAY_MS && item.at <= now,
  )
}

/** Inside the limits: one per crash key per day, three per day on this device. */
export function withinLimits(signal: CrashSignal, now = Date.now()): boolean {
  const today = sentToday(now)
  return today.length < SIGNALS_PER_DAY && !today.some((item) => item.key === crashKey(signal))
}

/**
 * Send what the last page left, once per page, when the vault is open and the
 * session online. Off, past the limits, or a server without the bug route: it is
 * dropped. A network failure keeps it for the next start.
 */
export async function sendCrashSignal(bridge: EnclaveBridge, now = Date.now()): Promise<"sent" | "none" | "dropped" | "kept"> {
  if (attempted || !toSend) return "none"
  attempted = true
  const signal = toSend
  const drop = (): "dropped" => {
    toSend = null
    remove(KEY_PENDING)
    return "dropped"
  }
  if (!crashSignalOn() || !withinLimits(signal, now)) return drop()
  const bugs = bridge.bugs
  if (!bugs) return drop()
  try {
    if (!(await bugs.suportado())) return drop()
  } catch {
    return "kept"
  }
  try {
    await bugs.enviar(signalBody(signal))
  } catch (error) {
    const message = (error as Error)?.message ?? ""
    // Only the network keeps it: a refusal would refuse again.
    return message.includes("could not reach") ? "kept" : drop()
  }
  write(KEY_SENT, JSON.stringify([...sentToday(now), { key: crashKey(signal), at: now }]))
  write(KEY_LAST, JSON.stringify({ at: now, text: signalText(signal) }))
  drop()
  return "sent"
}

/** For tests: back to a page that has not started. */
export function forgetCrashSignal(): void {
  stopMarking?.()
  stopMarking = null
  marking = false
  phase = "unlock"
  toSend = null
  attempted = false
  counterSource = null
  profileStats = null
  profilesCarried = {}
  profilesLast = null
  hostKind = undefined
  reloadAsked = null
  startNoted = null
  crashShown = false
  clearTimeout(healthyTimer)
  healthyTimer = undefined
  ended = false
  for (const key of [KEY_MARK, KEY_PENDING, KEY_SENT, KEY_OFF, KEY_LAST, KEY_DEATHS, KEY_AUTO_RELOADS]) remove(key)
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(KEY_MARK)
  } catch {
    // As `remove`.
  }
}

/** For tests: the next start of the same page (the mark and the pending signal stay in storage). */
export function simulateNextStart(): void {
  stopMarking?.()
  stopMarking = null
  marking = false
  phase = "unlock"
  toSend = null
  attempted = false
  reloadAsked = null
  startNoted = null
  crashShown = false
  clearTimeout(healthyTimer)
  healthyTimer = undefined
  ended = false
}
