import { describe, expect, it } from "vitest"
import { OFFICIAL_BOT_IDS, OFFICIAL_BOT_MANIFESTS, OFFICIAL_BOT_SENDS_PER_MINUTE, parseOfficialBotsFile } from "./officialBots.js"

const base = { channel: "!abc:example.org", name: "News" }

describe("the official bots' configuration file", () => {
  it("reads a file with defaults filled in", () => {
    const file = parseOfficialBotsFile(JSON.stringify({ version: 1, bots: [{ bot: "rss", ...base, settings: { feeds: [{ url: "https://example.org/feed.xml" }] } }] }))
    const entry = file.bots[0]!
    expect(entry.rooms).toEqual([])
    if (entry.bot !== "rss") throw new Error("wrong bot")
    expect(entry.settings.feeds[0]!.intervalMinutes).toBe(15)
    expect(entry.settings.maxItemsPerRead).toBe(5)
  })

  it("refuses a feed that is not http or https, or carries a password", () => {
    for (const url of ["file:///etc/passwd", "ftp://example.org/x", "https://user:pw@example.org/feed"]) {
      expect(() => parseOfficialBotsFile(JSON.stringify({ version: 1, bots: [{ bot: "rss", ...base, settings: { feeds: [{ url }] } }] }))).toThrow(/settings\.feeds\.0\.url/)
    }
  })

  it("refuses a webhook without its secret, and a role without rules", () => {
    const github = { bot: "github", ...base, settings: { mode: "webhook", repos: [{ repo: "owner/name", events: ["releases"] }] } }
    expect(() => parseOfficialBotsFile(JSON.stringify({ version: 1, bots: [github] }))).toThrow(/webhookSecret/)
    const welcome = { bot: "welcome", ...base, settings: { welcomeText: "Hello {member}", role: "member" } }
    expect(() => parseOfficialBotsFile(JSON.stringify({ version: 1, bots: [welcome] }))).toThrow(/rulesText/)
  })

  it("refuses a repository name that is not owner/name", () => {
    const github = { bot: "github", ...base, settings: { repos: [{ repo: "../../etc", events: ["issues"] }] } }
    expect(() => parseOfficialBotsFile(JSON.stringify({ version: 1, bots: [github] }))).toThrow(/repo/)
  })

  it("has a manifest for every bot, under the public room's cap of 30 sends per minute", () => {
    for (const id of OFFICIAL_BOT_IDS) {
      expect(OFFICIAL_BOT_MANIFESTS[id].id).toBe(id)
      expect(OFFICIAL_BOT_MANIFESTS[id].maxSendsPerMinute).toBeLessThanOrEqual(OFFICIAL_BOT_SENDS_PER_MINUTE)
    }
    expect(OFFICIAL_BOT_SENDS_PER_MINUTE).toBeLessThan(30)
  })
})
