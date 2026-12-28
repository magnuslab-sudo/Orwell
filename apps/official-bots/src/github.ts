import type { GithubEvent, OfficialBotEntry } from "@enclave/protocol"
import { mergeSeen } from "./state.js"
import { USER_AGENT, backoffDelay, readLimitedText, repeatEvery, retryAfterMs, type PluginContext, type RunningPlugin } from "./plugin.js"

type GithubEntry = Extract<OfficialBotEntry, { bot: "github" }>

/** One thing that happened in a repository, as every forge can say it. */
export interface ForgeEvent {
  /** Stable per thing and action: the dedupe key. */
  key: string
  repo: string
  kind: GithubEvent
  /** "published", "opened", "closed", "merged", "reopened". */
  action: string
  number?: number
  title: string
  url: string
}

/**
 * The adapter shape. GitHub now; Codeberg (Gitea/Forgejo API) and GitLab fit
 * the same two calls later: list the newest items of one kind, and read one
 * signed webhook delivery.
 */
export interface ForgeAdapter {
  name: string
  list(repo: string, kind: GithubEvent, etag: string | undefined): Promise<{ events: ForgeEvent[]; etag?: string; unchanged: boolean }>
  /** One webhook delivery, already checked for its signature by the host that received it. */
  readDelivery(eventName: string, payload: unknown): ForgeEvent | null
}

export class RateLimitError extends Error {
  readonly waitMs: number
  constructor(message: string, waitMs: number) {
    super(message)
    this.waitMs = waitMs
  }
}

const MAX_RESPONSE_BYTES = 1024 * 1024

export function githubAdapter(fetcher: typeof fetch, now: () => number, token?: string, api = "https://api.github.com"): ForgeAdapter {
  const paths: Record<GithubEvent, string> = {
    releases: "releases?per_page=10",
    issues: "issues?state=all&sort=created&direction=desc&per_page=20",
    pulls: "pulls?state=all&sort=created&direction=desc&per_page=20",
  }
  return {
    name: "GitHub",
    async list(repo, kind, etag) {
      const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": USER_AGENT }
      if (etag) headers["if-none-match"] = etag
      if (token) headers.authorization = `Bearer ${token}`
      const response = await fetcher(`${api}/repos/${repo}/${paths[kind]}`, { headers: headers, signal: AbortSignal.timeout(20_000) })
      if (response.status === 304) return { events: [], unchanged: true, ...(etag ? { etag } : {}) }
      if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
        const reset = Number(response.headers.get("x-ratelimit-reset") ?? 0) * 1000
        const wait = Math.max(retryAfterMs(response.headers.get("retry-after"), now()), reset > 0 ? reset - now() : 0, 60_000)
        throw new RateLimitError(`rate limited (HTTP ${response.status})`, wait)
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const list = JSON.parse(await readLimitedText(response, MAX_RESPONSE_BYTES)) as Record<string, unknown>[]
      if (!Array.isArray(list)) throw new Error("the answer is not a list")
      const events = list.flatMap((item): ForgeEvent[] => {
        if (kind === "releases") {
          if (item.draft === true) return []
          return [{ key: `release:${String(item.id)}`, repo, kind, action: "published", title: String(item.name || item.tag_name || ""), url: String(item.html_url ?? "") }]
        }
        // The issues list holds pull requests too; they belong to "pulls".
        if (kind === "issues" && item.pull_request !== undefined) return []
        const number = Number(item.number)
        return [{ key: `${kind}:${number}:opened`, repo, kind, action: "opened", number, title: String(item.title ?? ""), url: String(item.html_url ?? "") }]
      })
      const newEtag = response.headers.get("etag") ?? undefined
      return { events, unchanged: false, ...(newEtag ? { etag: newEtag } : {}) }
    },
    readDelivery(githubEvent, payload) {
      const data = (payload ?? {}) as Record<string, any>
      const repo = String(data.repository?.full_name ?? "")
      if (githubEvent === "release" && data.action === "published" && data.release && !data.release.draft) {
        const r = data.release
        return { key: `release:${String(r.id)}`, repo, kind: "releases", action: "published", title: String(r.name || r.tag_name || ""), url: String(r.html_url ?? "") }
      }
      if (githubEvent === "issues" && ["opened", "closed", "reopened"].includes(data.action) && data.issue) {
        const i = data.issue
        return { key: `issues:${i.number}:${data.action}:${i.updated_at ?? ""}`, repo, kind: "issues", action: String(data.action), number: Number(i.number), title: String(i.title ?? ""), url: String(i.html_url ?? "") }
      }
      if (githubEvent === "pull_request" && ["opened", "closed", "reopened"].includes(data.action) && data.pull_request) {
        const p = data.pull_request
        const action = data.action === "closed" && p.merged ? "merged" : String(data.action)
        return { key: `pulls:${p.number}:${action}:${p.updated_at ?? ""}`, repo, kind: "pulls", action, number: Number(p.number), title: String(p.title ?? ""), url: String(p.html_url ?? "") }
      }
      return null
    },
  }
}

const KIND_NAMES: Record<GithubEvent, string> = { releases: "Release", issues: "Issue", pulls: "Pull request" }

export function eventText(event: ForgeEvent): string {
  const number = event.number === undefined ? "" : ` #${event.number}`
  const title = event.title.replace(/\s+/g, " ").trim().slice(0, 300)
  const url = /^https:\/\//.test(event.url) ? `\n${event.url}` : ""
  return `${event.repo}: ${KIND_NAMES[event.kind]}${number} ${event.action}: ${title}${url}`
}

/**
 * The GitHub bot. Poll mode reads public repositories through the REST API
 * (60 requests per hour without a token; `GITHUB_TOKEN` in the bot's
 * environment raises it). The first read marks what is there as seen. Webhook
 * mode listens on a local port for GitHub's deliveries, checks
 * `X-Hub-Signature-256` with the shared secret, and posts the configured
 * events of the configured repositories only.
 */
export type WebhookServer = (ctx: PluginContext<GithubEntry>, adapter: ForgeAdapter) => RunningPlugin & { port: Promise<number> }

export function startGithub(
  ctx: PluginContext<GithubEntry>,
  adapter: ForgeAdapter,
  firstDelayMs = 0,
  webhookServer?: WebhookServer,
): RunningPlugin & { port?: Promise<number> } {
  const settings = ctx.entry.settings
  if (settings.mode === "webhook") {
    // A webhook needs a port that GitHub can reach: the hosted process has one, an app does not.
    if (webhookServer) return webhookServer(ctx, adapter)
    ctx.log("github: webhook mode needs the hosted runtime; this runtime reads nothing")
    return { stop: async () => {} }
  }
  const intervalMs = settings.intervalMinutes * 60_000
  const loops = settings.repos.flatMap(({ repo, events }, i) =>
    events.map((kind, j) => {
      let failures = 0
      const key = `gh:${repo}:${kind}`
      return repeatEvery(ctx.clock, firstDelayMs + (i * events.length + j) * 2_000, async () => {
        try {
          await readRepo(ctx, adapter, repo, kind, key)
          failures = 0
          return intervalMs
        } catch (error) {
          failures++
          if (failures === 1) ctx.log(`github: ${repo} ${kind} failed: ${error instanceof Error ? error.message : "unknown"}`)
          return backoffDelay(intervalMs, failures, error instanceof RateLimitError ? error.waitMs : 0)
        }
      })
    }),
  )
  return {
    async stop() {
      await Promise.all(loops.map((loop) => loop.stop()))
    },
  }
}

/** The events of one read that go out one by one. */
const MAX_EVENTS_PER_READ = 5
const KIND_NAME: Record<GithubEvent, string> = { releases: "release", issues: "issue", pulls: "pull request" }

export async function readRepo(ctx: PluginContext<GithubEntry>, adapter: ForgeAdapter, repo: string, kind: GithubEvent, key: string): Promise<void> {
  const previous = ctx.state.get<{ seen: string[]; etag?: string }>(key)
  const match = await adapter.list(repo, kind, previous?.etag)
  if (match.unchanged) return
  const keys = match.events.map((event) => event.key)
  const etag = match.etag ? { etag: match.etag } : {}
  if (!previous) {
    ctx.state.set(key, { seen: mergeSeen([], keys), ...etag })
    return
  }
  const seen = new Set(previous.seen)
  const added = match.events.filter((event) => !seen.has(event.key)).reverse()
  const toPost = added.slice(-MAX_EVENTS_PER_READ)
  const toCount = added.length - toPost.length
  ctx.state.set(key, { seen: mergeSeen(previous.seen, keys), ...etag })
  // The older ones in one line, as the RSS bot does: marked as seen, they never come again (K-8).
  if (toCount > 0) await ctx.post(`${repo}: ${toCount} more new ${KIND_NAME[kind]}${toCount === 1 ? "" : "s"}. See https://github.com/${repo}/${kind}`)
  for (const event of toPost) await ctx.post(eventText(event))
}

/** Posts one delivered event, once: the dedupe of the webhook path. */
export async function postDelivered(ctx: PluginContext<GithubEntry>, event: ForgeEvent): Promise<boolean> {
  const wanted = ctx.entry.settings.repos.find((r) => r.repo.toLowerCase() === event.repo.toLowerCase())
  if (!wanted?.events.includes(event.kind)) return false
  const seen = ctx.state.get<string[]>("gh:webhook") ?? []
  if (seen.includes(event.key)) return false
  ctx.state.set("gh:webhook", mergeSeen(seen, [event.key]))
  await ctx.post(eventText(event))
  return true
}
