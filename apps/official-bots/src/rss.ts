import { officialFeedItemText, type OfficialBotEntry } from "@enclave/protocol"
import { mergeSeen } from "./state.js"
import { parseFeed, type FeedItem } from "./feed.js"
import { USER_AGENT, backoffDelay, readLimitedText, repeatEvery, retryAfterMs, type PluginContext, type RunningPlugin } from "./plugin.js"

type RssEntry = Extract<OfficialBotEntry, { bot: "rss" }>

/** A feed larger than this is refused: 2 MiB is hundreds of items. */
export const FEED_MAX_BYTES = 2 * 1024 * 1024

interface FeedState {
  seen: string[]
  etag?: string
  lastModified?: string
}

/**
 * The RSS/Atom bot: reads each feed on its own interval and posts the items it
 * has not posted before.
 *
 * - The first read of a feed marks every item as seen and posts nothing, so a
 *   new bot does not flood the room with a year of posts.
 * - Dedupe by guid (or id, link, title and date), kept for the last 500 items.
 * - Conditional GET (ETag, Last-Modified): a feed that did not change costs a 304.
 * - A failed read waits longer each time (doubled, up to six hours), and at
 *   least what `Retry-After` asks. The log says it once per change, not per try.
 * - At most `maxItemsPerRead` posts from one read, oldest first; the rest are
 *   one line with the count.
 */
export function startRss(ctx: PluginContext<RssEntry>, firstDelayMs = 0): RunningPlugin {
  const loops = ctx.entry.settings.feeds.map((feed, index) => {
    let failures = 0
    const key = `feed:${feed.url}`
    const intervalMs = feed.intervalMinutes * 60_000
    return repeatEvery(ctx.clock, firstDelayMs + index * 2_000, async () => {
      try {
        const asked = await readOnce(ctx, feed.url, key)
        if (failures > 0) ctx.log(`rss: feed ${index + 1} reads again`)
        failures = 0
        return Math.max(intervalMs, asked)
      } catch (error) {
        failures++
        const asked = error instanceof ErrorWithWait ? error.waitMs : 0
        if (failures === 1) ctx.log(`rss: feed ${index + 1} failed: ${error instanceof Error ? error.message : "unknown"}`)
        return backoffDelay(intervalMs, failures, asked)
      }
    })
  })
  return {
    async stop() {
      await Promise.all(loops.map((loop) => loop.stop()))
    },
  }
}

class ErrorWithWait extends Error {
  readonly waitMs: number
  constructor(message: string, waitMs: number) {
    super(message)
    this.waitMs = waitMs
  }
}

/** One read of one feed. Returns the wait the server asked for (0 when none). */
export async function readOnce(ctx: PluginContext<RssEntry>, url: string, key: string): Promise<number> {
  const previous = ctx.state.get<FeedState>(key)
  const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8" }
  if (previous?.etag) headers["if-none-match"] = previous.etag
  if (previous?.lastModified) headers["if-modified-since"] = previous.lastModified
  const response = await ctx.fetch(url, { headers: headers, redirect: "follow", signal: AbortSignal.timeout(20_000) })
  if (response.status === 304) return 0
  if (response.status === 429 || response.status === 503) {
    throw new ErrorWithWait(`HTTP ${response.status}`, retryAfterMs(response.headers.get("retry-after"), ctx.now()))
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const feed = parseFeed(await readLimitedText(response, FEED_MAX_BYTES), response.url || url)
  const etag = response.headers.get("etag") ?? undefined
  const lastModified = response.headers.get("last-modified") ?? undefined
  const validators = { ...(etag ? { etag } : {}), ...(lastModified ? { lastModified } : {}) }
  const keys = feed.items.map((item) => item.key)

  if (!previous) {
    ctx.state.set(key, { seen: mergeSeen([], keys), ...validators })
    return 0
  }
  const seen = new Set(previous.seen)
  // Feeds list newest first: the new ones go out oldest first, as they happened.
  const added = feed.items.filter((item) => !seen.has(item.key)).reverse()
  const max = ctx.entry.settings.maxItemsPerRead
  const toPost = added.slice(Math.max(0, added.length - max))
  const toCount = added.length - toPost.length
  // State first: a crash after this posts nothing twice. It may skip, never repeat.
  ctx.state.set(key, { seen: mergeSeen(previous.seen, keys), ...validators })
  if (toCount > 0) await ctx.post(`${feed.title || "Feed"}: ${toCount} more new ${toCount === 1 ? "item" : "items"}. See ${url}`)
  for (const item of toPost) await ctx.post(itemText(feed.title, item))
  return 0
}

export function itemText(feedTitle: string, item: FeedItem): string {
  return officialFeedItemText(feedTitle, item.title, item.link ?? "")
}
