import { createHmac } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import { githubAdapter, startGithub, readRepo, eventText } from "./github.js"
import { listenForWebhooks, validSignature } from "./githubWebhook.js"
import { testContext, response } from "./testHelpers.js"

const ENTRY = { bot: "github", channel: "!c:example.org", name: "GitHub", settings: { repos: [{ repo: "owner/app", events: ["releases", "issues", "pulls"] }] } }

describe("the GitHub adapter", () => {
  it("lists releases without drafts, and issues without pull requests", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith("/releases?per_page=10")) {
        return response(JSON.stringify([{ id: 2, name: "", tag_name: "v2", html_url: "https://github.com/owner/app/releases/v2" }, { id: 3, draft: true, name: "draft" }]))
      }
      return response(JSON.stringify([{ number: 7, title: "Crash", html_url: "https://github.com/owner/app/issues/7" }, { number: 8, title: "PR", pull_request: {} }]), { headers: { etag: '"e"' } })
    })
    const adapter = githubAdapter(fetcher as unknown as typeof fetch, Date.now)
    expect((await adapter.list("owner/app", "releases", undefined)).events).toEqual([
      { key: "release:2", repo: "owner/app", kind: "releases", action: "published", title: "v2", url: "https://github.com/owner/app/releases/v2" },
    ])
    const issues = await adapter.list("owner/app", "issues", undefined)
    expect(issues.events.map((e) => e.number)).toEqual([7])
    expect(issues.etag).toBe('"e"')
    expect(fetcher.mock.calls[1]![0]).toBe("https://api.github.com/repos/owner/app/issues?state=all&sort=created&direction=desc&per_page=20")
  })

  it("sends the token only when there is one, and waits for the rate limit's reset", async () => {
    const now = 1_000_000_000_000
    const fetcher = vi.fn(async () => new Response("limit", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(now / 1000 + 600) } }))
    const adapter = githubAdapter(fetcher as unknown as typeof fetch, () => now, "secret-token")
    await expect(adapter.list("owner/app", "pulls", undefined)).rejects.toMatchObject({ waitMs: 600_000 })
    const request = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect((request[1].headers as Record<string, string>).authorization).toBe("Bearer secret-token")
  })

  it("checks X-Hub-Signature-256 in constant time, and refuses a wrong one", () => {
    const body = Buffer.from('{"a":1}')
    const good = `sha256=${createHmac("sha256", "a-long-shared-secret").update(body).digest("hex")}`
    expect(validSignature(body, "a-long-shared-secret", good)).toBe(true)
    expect(validSignature(body, "another-secret-xx", good)).toBe(false)
    expect(validSignature(body, "a-long-shared-secret", undefined)).toBe(false)
    expect(validSignature(body, "a-long-shared-secret", "sha256=00")).toBe(false)
  })
})

describe("the GitHub bot", () => {
  it("poll: the first read is quiet, the next posts what is new", async () => {
    let list = [{ number: 1, title: "Old", html_url: "https://github.com/owner/app/issues/1" }]
    const ctx = testContext(ENTRY, (async () => response(JSON.stringify(list))) as unknown as typeof fetch)
    const adapter = githubAdapter(ctx.fetch, Date.now)
    await readRepo(ctx as never, adapter, "owner/app", "issues", "k")
    expect(ctx.posted).toEqual([])
    list = [{ number: 2, title: "New  bug", html_url: "https://github.com/owner/app/issues/2" }, ...list]
    await readRepo(ctx as never, adapter, "owner/app", "issues", "k")
    expect(ctx.posted.map((p) => p.text)).toEqual(["owner/app: Issue #2 opened: New bug\nhttps://github.com/owner/app/issues/2"])
  })

  it("more new events than it posts: the rest are counted in one line, never lost in silence (K-8)", async () => {
    const issues = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ number: to - i, title: `Bug ${to - i}`, html_url: `https://github.com/owner/app/issues/${to - i}` }))
    let list = issues(1, 1)
    const ctx = testContext(ENTRY, (async () => response(JSON.stringify(list))) as unknown as typeof fetch)
    const adapter = githubAdapter(ctx.fetch, Date.now)
    await readRepo(ctx as never, adapter, "owner/app", "issues", "k")
    list = issues(1, 10)
    await readRepo(ctx as never, adapter, "owner/app", "issues", "k")
    expect(ctx.posted.map((p) => p.text.split("\n")[0])).toEqual([
      "owner/app: 4 more new issues. See https://github.com/owner/app/issues",
      ...[6, 7, 8, 9, 10].map((n) => `owner/app: Issue #${n} opened: Bug ${n}`),
    ])
    list = issues(1, 16)
    await readRepo(ctx as never, adapter, "owner/app", "issues", "k")
    expect(ctx.posted[6]!.text).toBe("owner/app: 1 more new issue. See https://github.com/owner/app/issues")
  })

  it("a link that is not https does not reach the message", () => {
    expect(eventText({ key: "x", repo: "o/r", kind: "releases", action: "published", title: "v1", url: "javascript:alert(1)" })).toBe("o/r: Release published: v1")
  })

  it("webhook: posts a signed delivery of a configured event once, and refuses a bad signature", async () => {
    const secret = "a-long-shared-secret"
    const ctx = testContext({ ...ENTRY, settings: { mode: "webhook", webhookSecret: secret, webhookPort: 1, repos: [{ repo: "owner/app", events: ["pulls"] }] } })
    // Port 0: a free one, for the test.
    ;(ctx.entry.settings as { webhookPort: number }).webhookPort = 0
    const plugin = startGithub(ctx as never, githubAdapter(ctx.fetch, Date.now), 0, listenForWebhooks)
    const port = await plugin.port!
    const deliver = (event: string, data: unknown, signWith = secret): Promise<Response> => {
      const body = JSON.stringify(data)
      return fetch(`http://127.0.0.1:${port}/github`, {
        method: "POST",
        headers: { "x-github-event": event, "x-hub-signature-256": `sha256=${createHmac("sha256", signWith).update(body).digest("hex")}` },
        body: body,
      })
    }
    const merged = { action: "closed", repository: { full_name: "owner/app" }, pull_request: { number: 5, title: "Fix", merged: true, html_url: "https://github.com/owner/app/pull/5", updated_at: "t1" } }
    expect((await deliver("pull_request", merged)).status).toBe(202)
    expect((await deliver("pull_request", merged)).status).toBe(204)
    expect((await deliver("pull_request", merged, "the-wrong-secret-x")).status).toBe(401)
    // Not configured for this room: issues.
    expect((await deliver("issues", { action: "opened", repository: { full_name: "owner/app" }, issue: { number: 1, title: "x" } })).status).toBe(204)
    // Another repository.
    expect((await deliver("pull_request", { ...merged, repository: { full_name: "evil/app" } })).status).toBe(204)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ctx.posted.map((p) => p.text)).toEqual(["owner/app: Pull request #5 merged: Fix\nhttps://github.com/owner/app/pull/5"])
    expect(ctx.lines.join("\n")).not.toContain(secret)
    await plugin.stop()
  })
})
