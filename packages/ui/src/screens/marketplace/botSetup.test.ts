import { describe, expect, it } from "vitest"
import { parseOfficialBotsFile } from "@enclave/protocol"
import {
  FAILURE_THRESHOLDS,
  FEED_INTERVALS_MINUTES,
  UPTIME_INTERVALS_SECONDS,
  assignableRoles,
  buildEntry,
  emptyForm,
  feedItemPreview,
  formFromEntry,
  intervalChoices,
  isOneEmoji,
  welcomePreview,
} from "./botSetup.js"

const CHANNEL = "!abc:example.org"
const roundTrip = (entry: unknown) => parseOfficialBotsFile(JSON.stringify({ version: 1, bots: [entry] })).bots[0]

describe("the bot setup: RSS", () => {
  it("one row per feed, each with its own interval; the host accepts the entry", () => {
    const form = {
      ...emptyForm("rss", CHANNEL, "News", "x"),
      rooms: ["lobby"],
      feeds: [
        { url: " https://example.org/feed.xml ", intervalMinutes: 15 },
        { url: "", intervalMinutes: 15 },
        { url: "https://example.org/b.xml", intervalMinutes: 60 },
      ],
    }
    const built = buildEntry("rss", form)
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.entry).toMatchObject({
      bot: "rss",
      runtime: "local",
      rooms: ["lobby"],
      settings: { feeds: [{ url: "https://example.org/feed.xml", intervalMinutes: 15 }, { url: "https://example.org/b.xml", intervalMinutes: 60 }] },
    })
    expect(roundTrip(built.entry)).toEqual(built.entry)
  })

  it("a new form has one empty feed row at 15 minutes", () => {
    expect(emptyForm("rss", CHANNEL, "News", "x").feeds).toEqual([{ url: "", intervalMinutes: 15 }])
  })

  it("points at the feed row with the problem", () => {
    expect(buildEntry("rss", emptyForm("rss", CHANNEL, "News", "x"))).toEqual({ ok: false, field: "feeds", index: 0 })
    const bad = { ...emptyForm("rss", CHANNEL, "News", "x"), feeds: [{ url: "https://a.example/f", intervalMinutes: 15 }, { url: "javascript:alert(1)", intervalMinutes: 15 }] }
    expect(buildEntry("rss", bad)).toEqual({ ok: false, field: "feeds", index: 1 })
    const slow = { ...emptyForm("rss", CHANNEL, "News", "x"), feeds: [{ url: "https://a.example/f", intervalMinutes: 2 }] }
    expect(buildEntry("rss", slow)).toEqual({ ok: false, field: "feedInterval", index: 0 })
    expect(buildEntry("rss", { ...emptyForm("rss", CHANNEL, "", "x"), feeds: [{ url: "https://a.example/f", intervalMinutes: 15 }] })).toEqual({ ok: false, field: "name" })
  })

  it("the preview is the bot's own item format", () => {
    expect(feedItemPreview("https://news.example.org/feed.xml", "A new item")).toBe("news.example.org: A new item\nhttps://news.example.org/…")
    expect(feedItemPreview("", "A new item")).toBe("A new item")
  })

  it("edit gives back each feed with its interval", () => {
    const built = buildEntry("rss", { ...emptyForm("rss", CHANNEL, "News", "x"), feeds: [{ url: "https://a.example/f", intervalMinutes: 30 }, { url: "https://b.example/f", intervalMinutes: 5 }] })
    expect(built.ok && formFromEntry(built.entry).feeds).toEqual([
      { url: "https://a.example/f", intervalMinutes: 30 },
      { url: "https://b.example/f", intervalMinutes: 5 },
    ])
  })
})

describe("the bot setup: GitHub", () => {
  it("owner/name or a full URL; the chosen events; polling on this device, never a webhook", () => {
    const form = { ...emptyForm("github", CHANNEL, "GH", "x"), repos: ["https://github.com/owner/app/", "other/lib"], githubEvents: ["releases" as const], intervalMinutes: 30 }
    const built = buildEntry("github", form)
    expect(built.ok && built.entry.bot === "github" && built.entry.settings).toEqual({
      mode: "poll",
      repos: [
        { repo: "owner/app", events: ["releases"] },
        { repo: "other/lib", events: ["releases"] },
      ],
      intervalMinutes: 30,
      webhookPort: 8791,
    })
  })

  it("a webhook form on this device still polls: no port is reachable here", () => {
    const built = buildEntry("github", { ...emptyForm("github", CHANNEL, "GH", "x"), repos: ["owner/app"], githubMode: "webhook" })
    expect(built.ok && built.entry.bot === "github" && built.entry.settings.mode).toBe("poll")
    expect(built.ok && built.entry.bot === "github" && built.entry.settings.webhookSecret).toBeUndefined()
  })

  it("all three events by default; problems point at the row or the events", () => {
    expect(emptyForm("github", CHANNEL, "GH", "x").githubEvents).toEqual(["releases", "issues", "pulls"])
    expect(buildEntry("github", { ...emptyForm("github", CHANNEL, "GH", "x"), repos: ["owner/app"], githubEvents: [] })).toEqual({ ok: false, field: "events" })
    expect(buildEntry("github", { ...emptyForm("github", CHANNEL, "GH", "x"), repos: ["owner/app", "not a repo"] })).toEqual({ ok: false, field: "repos", index: 1 })
  })
})

describe("the bot setup: uptime", () => {
  it("one check per address, named by its host, with the interval and the failure threshold", () => {
    const built = buildEntry("uptime", { ...emptyForm("uptime", CHANNEL, "Status", "x"), sites: ["https://shop.example.org/health"], intervalSeconds: 300, failuresBeforeDown: 2 })
    expect(built.ok && built.entry.bot === "uptime" && built.entry.settings.checks[0]).toMatchObject({ name: "shop.example.org", intervalSeconds: 300, failuresBeforeDown: 2 })
  })

  it("defaults: one minute, three failures", () => {
    const form = emptyForm("uptime", CHANNEL, "Status", "x")
    expect([form.intervalSeconds, form.failuresBeforeDown, form.sites]).toEqual([60, 3, [""]])
  })

  it("points at the address row with the problem", () => {
    expect(buildEntry("uptime", { ...emptyForm("uptime", CHANNEL, "Status", "x"), sites: ["ftp://example.org"] })).toEqual({ ok: false, field: "sites", index: 0 })
  })
})

describe("the bot setup: welcome", () => {
  it("text, rules, emoji and a role the person may give", () => {
    const form = { ...emptyForm("welcome", CHANNEL, "W", "Hi {member}"), rulesText: "Be kind.", acceptEmoji: "👍", role: "member" }
    const built = buildEntry("welcome", form, { assignableRoles: ["member"] })
    expect(built.ok && built.entry.settings).toEqual({ welcomeText: "Hi {member}", rulesText: "Be kind.", acceptEmoji: "👍", role: "member" })
  })

  it("a role the person may not give is refused at the role field", () => {
    const form = { ...emptyForm("welcome", CHANNEL, "W", "Hi"), rulesText: "Be kind.", role: "elder" }
    expect(buildEntry("welcome", form, { assignableRoles: ["member"] })).toEqual({ ok: false, field: "role" })
  })

  it("a role needs rules; an empty welcome and a non-emoji are refused", () => {
    expect(buildEntry("welcome", { ...emptyForm("welcome", CHANNEL, "W", "Hi"), role: "member" }, { assignableRoles: ["member"] })).toEqual({ ok: false, field: "rulesText" })
    expect(buildEntry("welcome", emptyForm("welcome", CHANNEL, "W", ""))).toEqual({ ok: false, field: "welcomeText" })
    expect(buildEntry("welcome", { ...emptyForm("welcome", CHANNEL, "W", "Hi"), acceptEmoji: "ok" })).toEqual({ ok: false, field: "emoji" })
  })

  it("one emoji only: flags, skin tones and joined emoji count as one", () => {
    for (const ok of ["✅", "👍🏽", "🇵🇹", "👩‍💻", "❤️"]) expect(isOneEmoji(ok), ok).toBe(true)
    for (const bad of ["", "a", "ok", "✅✅", "1", " ", "✅ x"]) expect(isOneEmoji(bad), bad).toBe(false)
  })

  it("the preview puts the member's mention where {member} is, or before the text", () => {
    expect(welcomePreview("Welcome, {member}!", "Ana")).toBe("Welcome, @Ana!")
    expect(welcomePreview("Read the rules.", "Ana")).toBe("@Ana Read the rules.")
  })

  it("the roles offered: only those this person may give, never Everyone, the administrator role, or a role that manages roles", () => {
    const roles = [
      { role: "@todos", name: "Everyone", powers: [] },
      { role: "admin", name: "Administrator", powers: [] },
      { role: "mods", name: "Moderators", powers: ["gerircargos" as const] },
      { role: "member", name: "Member", powers: [] },
      { role: "elder", name: "Elder", powers: [] },
    ]
    expect(assignableRoles(roles, (role) => role !== "elder").map((r) => r.role)).toEqual(["member"])
  })
})

describe("the bot's name is its account's display name (1.4.8)", () => {
  it("at most 12 graphemes, as every display name: a longer name is refused at the name field", () => {
    const rss = (name: string) => ({ ...emptyForm("rss", CHANNEL, name, "x"), feeds: [{ url: "https://a.example/f", intervalMinutes: 15 }] })
    expect(buildEntry("rss", rss("Twelve chars")).ok).toBe(true)
    expect(buildEntry("rss", rss("Thirteen char"))).toEqual({ ok: false, field: "name" })
    expect(buildEntry("rss", rss("👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻👩‍💻")).ok).toBe(true)
  })
})

describe("the interval choices", () => {
  it("fixed lists inside the schema's limits; a saved value outside the list stays offered", () => {
    expect(FEED_INTERVALS_MINUTES[0]).toBe(5)
    expect(FEED_INTERVALS_MINUTES.at(-1)).toBe(1440)
    expect(UPTIME_INTERVALS_SECONDS[0]).toBe(30)
    expect(UPTIME_INTERVALS_SECONDS.at(-1)).toBe(3600)
    expect(FAILURE_THRESHOLDS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(intervalChoices(FEED_INTERVALS_MINUTES, 20)).toContain(20)
    expect(intervalChoices(FEED_INTERVALS_MINUTES, 15)).toEqual([...FEED_INTERVALS_MINUTES])
  })
})
