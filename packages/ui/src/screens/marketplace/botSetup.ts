import {
  CARGO_ADMIN,
  CARGO_TODOS,
  GITHUB_EVENTS,
  OfficialBotEntry,
  officialBotEntryProblem,
  officialFeedItemText,
  type GithubEvent,
  type OfficialBotId,
  type OfficialBotRuntime,
  type Power,
} from "@enclave/protocol"
import { nomeValido } from "@enclave/client-core"

/**
 * From the "Add to community" form to the bot's configuration file.
 *
 * Each bot has its own fields (1.4.8): RSS a list of feeds, each with its own
 * interval; GitHub a list of repositories and the events; uptime a list of
 * addresses with one interval and one failure threshold; welcome the texts,
 * the emoji and a role. Pure, so the tests prove every field without a screen.
 * The file is checked with the same schema the bot host reads
 * (`@enclave/protocol`), so the app never gives a file the bot refuses.
 */

export interface FeedRow {
  url: string
  intervalMinutes: number
}

/** What the form holds: text as typed, before it is checked. Each bot reads only its own fields. */
export interface BotForm {
  runtime: OfficialBotRuntime
  channel: string
  rooms: string[]
  name: string
  /** RSS: one row per feed. */
  feeds: FeedRow[]
  /** GitHub: one repository per row, `owner/name` or its github.com URL. */
  repos: string[]
  githubEvents: GithubEvent[]
  /** Only the hosted runtime can take a webhook; on this device the bot always polls. */
  githubMode: "poll" | "webhook"
  webhookPort: string
  /** GitHub: minutes between two reads of one repository. */
  intervalMinutes: number
  /** Uptime: one address per row. */
  sites: string[]
  intervalSeconds: number
  failuresBeforeDown: number
  welcomeText: string
  rulesText: string
  /** The room of the rules. Empty: the room of the welcome. */
  rulesRoom: string
  acceptEmoji: string
  role: string
}

/** The choices of the interval lists: inside the schema's limits, so a choice is never refused. */
export const FEED_INTERVALS_MINUTES: readonly number[] = [5, 10, 15, 30, 60, 180, 360, 720, 1440]
export const UPTIME_INTERVALS_SECONDS: readonly number[] = [30, 60, 120, 300, 600, 1800, 3600]
export const FAILURE_THRESHOLDS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

/** The list, plus a saved value that is not in it (a file written by hand), in order. */
export function intervalChoices(list: readonly number[], current: number): number[] {
  return list.includes(current) ? [...list] : [...list, current].sort((a, b) => a - b)
}

export const MAX_FEEDS = 20
export const MAX_REPOS = 10
export const MAX_SITES = 20

export function emptyForm(bot: OfficialBotId, channel: string, name: string, welcomeText: string): BotForm {
  return {
    runtime: "local",
    channel,
    rooms: [],
    name,
    feeds: [{ url: "", intervalMinutes: 15 }],
    repos: [""],
    githubEvents: bot === "github" ? [...GITHUB_EVENTS] : [],
    githubMode: "poll",
    webhookPort: "8791",
    intervalMinutes: 15,
    sites: [""],
    intervalSeconds: 60,
    failuresBeforeDown: 3,
    welcomeText,
    rulesText: "",
    rulesRoom: "",
    acceptEmoji: "✅",
    role: "",
  }
}

/** The form field that has the first problem, for the screen to point at. `index`: the row of a list. */
export type BotFormField =
  | "channel"
  | "rooms"
  | "name"
  | "feeds"
  | "feedInterval"
  | "repos"
  | "sites"
  | "interval"
  | "failures"
  | "events"
  | "port"
  | "welcomeText"
  | "rulesText"
  | "emoji"
  | "role"

export type BotSetupResult = { ok: true; entry: OfficialBotEntry } | { ok: false; field: BotFormField; index?: number }

export interface BuildOptions {
  /** A random secret for a webhook (hosted runtime only). */
  secret?: () => string
  /** Welcome: the role ids this person may give (`assignableRoles`). Absent: not checked here. */
  assignableRoles?: readonly string[]
}

/** The rows the person filled in, with their row number on screen. */
const filled = <T>(rows: readonly T[], text: (row: T) => string): { row: T; index: number }[] =>
  rows.map((row, index) => ({ row, index })).filter(({ row }) => text(row).trim() !== "")

/** A random secret for GitHub webhooks: 32 bytes, hex. */
export function newWebhookSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

const repoOf = (text: string): string => text.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "")

export function buildEntry(bot: OfficialBotId, form: BotForm, options: BuildOptions = {}): BotSetupResult {
  const target = { channel: form.channel, rooms: form.rooms, name: form.name.trim(), runtime: form.runtime }
  /** The screen row of each list item the schema sees, so a problem points at the right row. */
  let rows: number[] = []
  let candidate: unknown
  switch (bot) {
    case "rss": {
      const feeds = filled(form.feeds, (f) => f.url)
      rows = feeds.map((f) => f.index)
      candidate = { bot, ...target, settings: { feeds: feeds.map(({ row }) => ({ url: row.url.trim(), intervalMinutes: row.intervalMinutes })) } }
      break
    }
    case "github": {
      const repos = filled(form.repos, (r) => r)
      rows = repos.map((r) => r.index)
      // A webhook needs a port that GitHub can reach: only the hosted runtime has one.
      const webhook = form.runtime === "hosted" && form.githubMode === "webhook"
      candidate = {
        bot,
        ...target,
        settings: {
          mode: webhook ? "webhook" : "poll",
          repos: repos.map(({ row }) => ({ repo: repoOf(row), events: form.githubEvents })),
          intervalMinutes: form.intervalMinutes,
          ...(webhook ? { webhookSecret: (options.secret ?? newWebhookSecret)(), webhookPort: integer(form.webhookPort) } : {}),
        },
      }
      break
    }
    case "uptime": {
      const sites = filled(form.sites, (s) => s)
      rows = sites.map((s) => s.index)
      candidate = {
        bot,
        ...target,
        settings: {
          checks: sites.map(({ row }) => ({
            name: hostOf(row.trim()),
            url: row.trim(),
            intervalSeconds: form.intervalSeconds,
            failuresBeforeDown: form.failuresBeforeDown,
          })),
        },
      }
      break
    }
    case "welcome": {
      candidate = {
        bot,
        ...target,
        settings: {
          welcomeText: form.welcomeText.trim(),
          rulesText: form.rulesText.trim(),
          ...(form.rulesRoom ? { rulesRoom: form.rulesRoom } : {}),
          acceptEmoji: form.acceptEmoji.trim(),
          ...(form.role ? { role: form.role } : {}),
        },
      }
      break
    }
  }
  // The name is the bot account's display name: 12 graphemes at most, like every display name (`NOME_MAX`).
  if (!nomeValido(form.name)) return { ok: false, field: "name" }
  const parsed = OfficialBotEntry.safeParse(candidate)
  if (!parsed.success) return problemAt(parsed.error.issues[0]?.path ?? [], rows)
  const problem = officialBotEntryProblem(parsed.data)
  if (problem) return { ok: false, field: problem.endsWith("rulesText") ? "rulesText" : "port" }
  if (parsed.data.bot === "welcome" && !isOneEmoji(parsed.data.settings.acceptEmoji)) return { ok: false, field: "emoji" }
  if (parsed.data.bot === "welcome" && parsed.data.settings.role !== undefined && options.assignableRoles && !options.assignableRoles.includes(parsed.data.settings.role)) {
    return { ok: false, field: "role" }
  }
  return { ok: true, entry: parsed.data }
}

const integer = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN)

function hostOf(url: string): string {
  try {
    return new URL(url).host.slice(0, 64) || "site"
  } catch {
    return "site"
  }
}

function problemAt(path: readonly PropertyKey[], rows: number[]): BotSetupResult {
  const [first, second, third, fourth] = path.map(String)
  if (first === "channel") return { ok: false, field: "channel" }
  if (first === "rooms") return { ok: false, field: "rooms" }
  if (first === "name") return { ok: false, field: "name" }
  if (second === "feeds" || second === "repos" || second === "checks") {
    const list: BotFormField = second === "feeds" ? "feeds" : second === "repos" ? "repos" : "sites"
    // No row at all: point at the first one.
    const index = third === undefined ? 0 : (rows[Number(third)] ?? 0)
    if (fourth === "events") return { ok: false, field: "events" }
    if (fourth === "intervalMinutes") return { ok: false, field: "feedInterval", index }
    if (fourth === "intervalSeconds") return { ok: false, field: "interval" }
    if (fourth === "failuresBeforeDown") return { ok: false, field: "failures" }
    return { ok: false, field: list, index }
  }
  if (second === "intervalMinutes") return { ok: false, field: "interval" }
  if (second === "webhookPort" || second === "webhookSecret") return { ok: false, field: "port" }
  if (second === "welcomeText") return { ok: false, field: "welcomeText" }
  if (second === "rulesText") return { ok: false, field: "rulesText" }
  if (second === "acceptEmoji") return { ok: false, field: "emoji" }
  if (second === "role") return { ok: false, field: "role" }
  return { ok: false, field: "name" }
}

/** The form of a bot already made, for "Edit": the inverse of `buildEntry`. */
export function formFromEntry(entry: OfficialBotEntry): BotForm {
  const base = { ...emptyForm(entry.bot, entry.channel, entry.name, ""), runtime: entry.runtime, rooms: [...entry.rooms] }
  switch (entry.bot) {
    case "rss":
      return { ...base, feeds: entry.settings.feeds.map((f) => ({ url: f.url, intervalMinutes: f.intervalMinutes })) }
    case "github":
      return {
        ...base,
        repos: entry.settings.repos.map((r) => r.repo),
        githubEvents: [...(entry.settings.repos[0]?.events ?? GITHUB_EVENTS)],
        githubMode: entry.settings.mode,
        intervalMinutes: entry.settings.intervalMinutes,
        webhookPort: String(entry.settings.webhookPort),
      }
    case "uptime":
      return {
        ...base,
        sites: entry.settings.checks.map((c) => c.url),
        intervalSeconds: entry.settings.checks[0]?.intervalSeconds ?? 60,
        failuresBeforeDown: entry.settings.checks[0]?.failuresBeforeDown ?? 3,
      }
    case "welcome":
      return { ...base, welcomeText: entry.settings.welcomeText, rulesText: entry.settings.rulesText, rulesRoom: entry.settings.rulesRoom ?? "", acceptEmoji: entry.settings.acceptEmoji, role: entry.settings.role ?? "" }
  }
}

/** RSS: how one new item of this feed looks in the room, with a sample title. */
export function feedItemPreview(feedUrl: string, sampleTitle: string): string {
  const url = webUrl(feedUrl.trim())
  return url ? officialFeedItemText(url.host, sampleTitle, `${url.origin}/…`) : officialFeedItemText("", sampleTitle, "")
}

function webUrl(text: string): URL | null {
  try {
    const url = new URL(text)
    return url.protocol === "https:" || url.protocol === "http:" ? url : null
  } catch {
    return null
  }
}

/** Welcome: the message as the bot posts it, with the member's mention (`welcome.ts`). */
export function welcomePreview(text: string, member: string): string {
  const trimmed = text.trim()
  return trimmed.includes("{member}") ? trimmed.split("{member}").join(`@${member}`) : `@${member} ${trimmed}`
}

const EMOJI_PART = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|‍|️|⃣|[#*0-9])+$/u
const EMOJI_CORE = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u

/** One emoji, as a person sees it: a flag, a skin tone or a joined emoji is one. */
export function isOneEmoji(text: string): boolean {
  const value = text.trim()
  if (value === "" || value !== text || value.length > 32 || !EMOJI_PART.test(value) || !EMOJI_CORE.test(value)) return false
  const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null
  return segmenter ? [...segmenter.segment(value)].length === 1 : value.length <= 8
}

/**
 * The roles the welcome bot may be set to give: those this person may give
 * themselves (`mayGive`: the 1.4.7 hierarchy, `Session.mayManageRole`), never
 * Everyone (everyone has it), never the administrator role, and never a role
 * that manages roles: anyone who reacts to the rules gets it.
 */
export function assignableRoles<R extends { role: string; powers?: readonly Power[] }>(roles: readonly R[], mayGive: (role: string) => boolean): R[] {
  return roles.filter((r) => r.role !== CARGO_TODOS && r.role !== CARGO_ADMIN && !(r.powers ?? []).includes("gerircargos") && mayGive(r.role))
}
