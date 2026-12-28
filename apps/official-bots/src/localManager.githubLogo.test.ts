import type { Session, Vault, VaultBackend } from "@enclave/client-core"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"
import { GITHUB_BOT_AVATAR, GITHUB_BOT_AVATAR_SVG_SHA256 } from "./botAvatars.js"
import { LocalBotsManager, type LocalBotRecord, type LocalBotsHost } from "./localManager.js"

/**
 * F19 (1.4.17): the GitHub bot has the GitHub logo as its photo when the person
 * who installs it chooses none. A chosen photo always wins. Old GitHub bots
 * with no photo get the logo once, through `profilePending`.
 *
 * No server here: a fake session records what the manager sends. The proof with
 * a real installed bot is in the 1.4.17 release gates.
 */

/** A 1x1 PNG: the photo the person chose. */
const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const CHANNEL = "!c:example.org"
const GITHUB = { bot: "github" as const, channel: CHANNEL, name: "GitHub", settings: { repos: [{ repo: "owner/app", events: ["releases" as const] }] } }
const RSS = { bot: "rss" as const, channel: CHANNEL, name: "News", settings: { feeds: [{ url: "https://example.org/feed.xml" }] } }

interface Sent {
  displayName: string
  avatarDataUrl?: string
}

/** A session that is in its channel at once and records each profile it sends. */
function fakeSession(sent: Sent[], published: { count: number }): Session {
  const fake = {
    connection: "online",
    commonRoom: "!common:example.org",
    channels: [CHANNEL],
    spaceMeta: () => ({}),
    on: () => () => {},
    loadIdentity: () => {},
    createIdentity: async () => ({ address: "bot@example.org" }),
    definirConviteDeComunidade: () => {},
    connect: async () => {},
    disconnect: () => {},
    reset: () => {},
    flush: async () => {},
    redeemInvite: async () => {},
    updateProfile: async (profile: Sent) => void sent.push({ ...profile }),
    publicarPerfilPendente: async () => void published.count++,
    rooms: () => [],
    members: () => [],
  }
  return fake as unknown as Session
}

function fakeHost(records: LocalBotRecord[], sent: Sent[], published: { count: number }) {
  const writes: LocalBotRecord[][] = []
  const host: LocalBotsHost = {
    readRecords: () => records,
    writeRecords: async (next) => {
      if (next !== records) records.splice(0, records.length, ...next)
      writes.push(structuredClone(next))
    },
    vaultBackend: () => ({}) as VaultBackend,
    deleteVault: async () => {},
    newVault: () => ({ create: async () => {}, unlock: async () => {}, lock: () => {} }) as unknown as Vault,
    newSession: () => fakeSession(sent, published),
    server: () => "https://example.org",
    offIds: () => [],
    setOffIds: async () => {},
    seat: async () => {},
  }
  return { host, writes }
}

const managers: LocalBotsManager[] = []
afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.stopAll()
})
const quiet = { log: () => {}, fetch: (async () => new Response("", { status: 404 })) as typeof fetch, firstDelayMs: 3_600_000 }

describe("the GitHub logo as the GitHub bot's default photo", () => {
  it("the logo is a 256 px PNG of 96 KB at most", () => {
    expect(GITHUB_BOT_AVATAR.startsWith("data:image/png;base64,")).toBe(true)
    const png = Buffer.from(GITHUB_BOT_AVATAR.slice("data:image/png;base64,".length), "base64")
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG")
    expect(png.readUInt32BE(16)).toBe(256)
    expect(png.readUInt32BE(20)).toBe(256)
    expect(GITHUB_BOT_AVATAR.length).toBeLessThanOrEqual(96 * 1024)
  })

  it("the logo was drawn from the SVG in the repository (run scripts/github-bot-avatar.mjs when it changes)", () => {
    const svg = readFileSync(new URL("../../../packages/ui/src/assets/bots/github.svg", import.meta.url))
    expect(createHash("sha256").update(svg).digest("hex")).toBe(GITHUB_BOT_AVATAR_SVG_SHA256)
  })

  it("install with no photo: the record and the bot's profile carry the logo", async () => {
    const records: LocalBotRecord[] = []
    const sent: Sent[] = []
    const { host } = fakeHost(records, sent, { count: 0 })
    const manager = new LocalBotsManager(host, quiet)
    managers.push(manager)
    await manager.install(GITHUB, "invite")
    expect(records[0]!.avatarDataUrl).toBe(GITHUB_BOT_AVATAR)
    expect(sent[0]!.avatarDataUrl).toBe(GITHUB_BOT_AVATAR)
  })

  it("the edit form gets no photo while the bot has only its default one: the logo is not a chosen photo", async () => {
    const records: LocalBotRecord[] = []
    const { host } = fakeHost(records, [], { count: 0 })
    const manager = new LocalBotsManager(host, quiet)
    managers.push(manager)
    const plain = await manager.install(GITHUB, "invite")
    const chosen = await manager.install(GITHUB, "invite", { avatarDataUrl: PHOTO })
    expect(manager.details(plain)).not.toHaveProperty("avatarDataUrl")
    expect(manager.details(chosen)?.avatarDataUrl).toBe(PHOTO)
  })

  it("install with a chosen photo: the photo wins", async () => {
    const records: LocalBotRecord[] = []
    const sent: Sent[] = []
    const { host } = fakeHost(records, sent, { count: 0 })
    const manager = new LocalBotsManager(host, quiet)
    managers.push(manager)
    await manager.install(GITHUB, "invite", { avatarDataUrl: PHOTO })
    expect(records[0]!.avatarDataUrl).toBe(PHOTO)
    expect(sent.map((s) => s.avatarDataUrl)).toEqual([PHOTO])
  })

  it("edit with the photo taken away: the GitHub bot goes back to the logo, not to an initial", async () => {
    const records: LocalBotRecord[] = []
    const sent: Sent[] = []
    const { host } = fakeHost(records, sent, { count: 0 })
    const manager = new LocalBotsManager(host, quiet)
    managers.push(manager)
    const id = await manager.install(GITHUB, "invite", { avatarDataUrl: PHOTO })
    await manager.update(id, { ...GITHUB, name: "Releases" }, {})
    expect(records[0]!.avatarDataUrl).toBe(GITHUB_BOT_AVATAR)
    // The bot's running session sends the new profile, with the logo.
    expect(sent.at(-1)).toEqual({ displayName: "Releases", donations: [], avatarDataUrl: GITHUB_BOT_AVATAR })
  })

  it("the other bots get no default photo", async () => {
    const records: LocalBotRecord[] = []
    const sent: Sent[] = []
    const { host } = fakeHost(records, sent, { count: 0 })
    const manager = new LocalBotsManager(host, quiet)
    managers.push(manager)
    await manager.install(RSS, "invite")
    expect(records[0]!.avatarDataUrl).toBeUndefined()
    expect(sent[0]!.avatarDataUrl).toBeUndefined()
  })

  it("an old GitHub bot with no photo gets the logo once, through profilePending; one with a photo keeps it", async () => {
    const base = { password: "p", address: "bot@example.org", createdAt: 1, state: {} }
    const records: LocalBotRecord[] = [
      { id: "old-plain", entry: { ...GITHUB, runtime: "local" } as LocalBotRecord["entry"], ...base },
      { id: "old-photo", entry: { ...GITHUB, runtime: "local" } as LocalBotRecord["entry"], avatarDataUrl: PHOTO, ...base },
      { id: "old-rss", entry: { ...RSS, runtime: "local" } as LocalBotRecord["entry"], ...base },
    ]
    const sent: Sent[] = []
    const published = { count: 0 }
    const { host } = fakeHost(records, sent, published)
    const first = new LocalBotsManager(host, quiet)
    managers.push(first)
    await first.startAll()
    const byId = (id: string) => records.find((r) => r.id === id)!
    expect(byId("old-plain").avatarDataUrl).toBe(GITHUB_BOT_AVATAR)
    expect(byId("old-plain").profilePending).toBeUndefined()
    expect(byId("old-photo").avatarDataUrl).toBe(PHOTO)
    expect(byId("old-rss").avatarDataUrl).toBeUndefined()
    // Only the old plain GitHub bot sent its profile, with the logo.
    expect(sent).toEqual([{ displayName: "GitHub", donations: [], avatarDataUrl: GITHUB_BOT_AVATAR }])
    expect(published.count).toBe(1)
    await first.stopAll()

    // The next start sends nothing again.
    const second = new LocalBotsManager(host, quiet)
    managers.push(second)
    await second.startAll()
    expect(sent).toHaveLength(1)
    expect(published.count).toBe(1)
  })
})
