import { afterEach, describe, expect, it, vi } from "vitest"
import { startRss, readOnce } from "./rss.js"
import { testContext, response } from "./testHelpers.js"

const item = (n: number): string => `<item><title>Item ${n}</title><link>https://example.org/${n}</link><guid>g${n}</guid></item>`
const feed = (...ns: number[]): string => `<rss><channel><title>News</title>${ns.map(item).join("")}</channel></rss>`
const ENTRY = { bot: "rss", channel: "!c:example.org", name: "News", settings: { feeds: [{ url: "https://example.org/feed.xml", intervalMinutes: 5 }], maxItemsPerRead: 2 } }

afterEach(() => vi.useRealTimers())

describe("the RSS bot", () => {
  it("posts nothing on the first read, then only new items, oldest first", async () => {
    let body = feed(2, 1)
    const fetcher = vi.fn(async () => response(body, { headers: { etag: '"v1"' } }))
    const ctx = testContext(ENTRY, fetcher as unknown as typeof fetch)
    await readOnce(ctx as never, "https://example.org/feed.xml", "k")
    expect(ctx.posted).toEqual([])
    body = feed(4, 3, 2, 1)
    await readOnce(ctx as never, "https://example.org/feed.xml", "k")
    expect(ctx.posted.map((p) => p.text)).toEqual(["News: Item 3\nhttps://example.org/3", "News: Item 4\nhttps://example.org/4"])
    // The same feed again: nothing twice.
    await readOnce(ctx as never, "https://example.org/feed.xml", "k")
    expect(ctx.posted).toHaveLength(2)
    // The validator goes back to the server.
    const lastCall = fetcher.mock.calls.at(-1) as unknown as [string, RequestInit]
    expect((lastCall[1].headers as Record<string, string>)["if-none-match"]).toBe('"v1"')
  })

  it("posts at most maxItemsPerRead, and counts the rest in one line", async () => {
    let body = feed(1)
    const ctx = testContext(ENTRY, (async () => response(body)) as unknown as typeof fetch)
    await readOnce(ctx as never, "https://example.org/feed.xml", "k")
    body = feed(6, 5, 4, 3, 2, 1)
    await readOnce(ctx as never, "https://example.org/feed.xml", "k")
    expect(ctx.posted.map((p) => p.text)).toEqual([
      "News: 3 more new items. See https://example.org/feed.xml",
      "News: Item 5\nhttps://example.org/5",
      "News: Item 6\nhttps://example.org/6",
    ])
  })

  it("a 304 posts nothing and keeps the state", async () => {
    const ctx = testContext(ENTRY, (async () => new Response(null, { status: 304 })) as unknown as typeof fetch)
    expect(await readOnce(ctx as never, "https://example.org/feed.xml", "k")).toBe(0)
    expect(ctx.posted).toEqual([])
  })

  it("backs off after failures, honours Retry-After, and logs once", async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn(async () => new Response("busy", { status: 503, headers: { "retry-after": "3600" } }))
    const ctx = testContext(ENTRY, fetcher as unknown as typeof fetch)
    const plugin = startRss(ctx as never)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledTimes(1)
    // The interval is 5 min, but the server asked for an hour.
    await vi.advanceTimersByTimeAsync(59 * 60_000)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(ctx.lines.filter((l) => l.includes("failed"))).toHaveLength(1)
    await plugin.stop()
  })
})
