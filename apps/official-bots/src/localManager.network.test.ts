import { Session, Vault } from "@enclave/client-core"
import { OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED, moradaDeSala } from "@enclave/protocol"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { CofreEmMemoria, ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../server/testes/cliente-de-teste.js"
import { LocalBotsManager, type LocalBotRecord, type LocalBotsHost } from "./localManager.js"

/**
 * "Run on this device", end to end against a disposable local server: the
 * person's own session is online in the app, the manager makes the bot's own
 * account, joins with an invite, the person's session lets it in, and the RSS
 * plugin posts a new item into the room. The feed is a fake `fetch`.
 */

let server: ServidorDeTeste
const accounts: ContaDeTeste[] = []
const managers: LocalBotsManager[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterAll(async () => {
  for (const manager of managers.splice(0)) await manager.stopAll()
  desligarContas(accounts.splice(0))
  await server?.fechar()
})

/** The host, as the app gives it: records in the person's vault, bot vaults kept on the device. */
function hostFor(person: ContaDeTeste): LocalBotsHost & { vaults: Map<string, CofreEmMemoria> } {
  const vaults = new Map<string, CofreEmMemoria>()
  return {
    vaults,
    offIds: () => JSON.parse(person.session.preferencias()["bots.off"] ?? "[]") as string[],
    setOffIds: (ids) => person.session.definirPreferencia("bots.off", JSON.stringify(ids)),
    readRecords: () => (person.vault.contents.localBots ?? []) as LocalBotRecord[],
    writeRecords: (records) => person.vault.update((contents) => void (contents.localBots = records)),
    vaultBackend: (id) => {
      if (!vaults.has(id)) vaults.set(id, new CofreEmMemoria())
      return vaults.get(id)!
    },
    deleteVault: async (id) => void vaults.delete(id),
    newVault: (backend) => new Vault(backend),
    newSession: (vault) => new Session(vault, { versaoDaApp: "1.4.6" }),
    server: () => server.casa,
  }
}

/** A 1x1 PNG: the bot's photo. */
const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

/** The bot's profile as a member's device holds it. */
const profileOf = (account: ContaDeTeste, address: string) =>
  account.session.directorySnapshot()[address]?.payload as { displayName?: string } | undefined

const bodies = (account: ContaDeTeste, channel: string) =>
  (account.vault.contents.history[channel] ?? []).map((m) => ({ body: String((m.payload as { body?: unknown }).body ?? ""), sender: m.sender, room: (m.payload as { room?: unknown }).room }))

describe("the in-app runtime of the official bots", { timeout: 240_000 }, () => {
  it("install makes the bot account, the person lets it in, RSS posts a new item; stop and start again catch up; remove leaves", async () => {
    const [ana] = await contasDeTeste(server, ["Ana"], { salaComum: false })
    accounts.push(ana!)
    const channel = moradaDeSala(server.casa)
    await ana!.session.createSpaceChannel(channel, "News")
    await ate(() => ana!.session.founderOf(channel) === ana!.address, "Ana founds the channel")
    await ana!.session.upsertRoom(channel, { room: "feeds", name: "feeds", kind: "text" })

    let feed = `<rss><channel><title>Town</title><item><title>Old</title><link>https://example.org/1</link><guid>1</guid></item></channel></rss>`
    const host = hostFor(ana!)
    const lines: string[] = []
    const manager = new LocalBotsManager(host, { fetch: (async () => new Response(feed)) as unknown as typeof fetch, firstDelayMs: 0, log: (l) => lines.push(l) })
    managers.push(manager)
    const seen: string[] = []
    manager.onChange((statuses) => seen.push(statuses.map((s) => s.status).join(",")))
    await manager.startAll()

    const { longa } = await ana!.session.criarConvite(channel, { maxUses: 1 })
    const id = await manager.install(
      { bot: "rss", channel, rooms: ["feeds"], name: "Town news", settings: { feeds: [{ url: "https://example.org/feed.xml", intervalMinutes: 5 }] } },
      longa,
      { avatarDataUrl: PHOTO },
    )
    await ate(() => manager.statuses()[0]?.status === "running", "the bot runs", 60_000)
    const record = (ana!.vault.contents.localBots as LocalBotRecord[])[0]!
    expect(record.id).toBe(id)
    expect(record.entry.runtime).toBe("local")
    // The bot is a member of its own: another address than the person's.
    expect(record.address).not.toBe(ana!.address)
    expect(ana!.session.membrosVisiveis(channel)).toContain(record.address)
    // Its vault is on the device, encrypted with a password that is only in the person's vault.
    expect(host.vaults.get(id)?.bytes?.byteLength).toBeGreaterThan(0)
    expect(new TextDecoder().decode(host.vaults.get(id)!.bytes!)).not.toContain(record.password)

    // Members see the bot's profile: its name and its photo.
    await ate(() => profileOf(ana!, record.address!)?.displayName === "Town news", "Ana sees the bot's name", 30_000)
    // The photo arrives as the profile's portrait (the device may keep its bytes in its media store).
    const avatar = (profileOf(ana!, record.address!) as { avatar?: { inline?: string; ref?: string; byteLength?: number } }).avatar
    expect(avatar?.inline === PHOTO || avatar?.byteLength === PHOTO.length || typeof avatar?.ref === "string").toBe(true)

    // The first read is quiet: the old item never goes out.
    await ate(() => (record.state[`rss:${channel}:feeds/feed:https://example.org/feed.xml`] as { seen?: string[] } | undefined)?.seen?.length === 1, "the first read is marked", 30_000)

    // The app closes; a new item comes out; the app opens again and the bot catches up.
    await manager.stopAll()
    expect(manager.statuses()[0]!.status).toBe("stopped")
    feed = feed.replace("<item>", `<item><title>Roads open</title><link>https://example.org/2</link><guid>2</guid></item><item>`)
    await manager.startAll()
    await ate(() => bodies(ana!, channel).some((m) => m.body === "Town: Roads open\nhttps://example.org/2" && m.sender === record.address && m.room === "feeds"), "Ana reads the new item from the bot", 60_000)
    expect(bodies(ana!, channel).some((m) => m.body.includes("Old"))).toBe(false)
    expect(seen.some((s) => s === "running")).toBe(true)

    // Edit: a new name reaches the members; the room changes; the bot runs again.
    await manager.update(id, { ...record.entry, name: "Town desk", rooms: ["feeds"] }, { avatarDataUrl: PHOTO })
    await ate(() => profileOf(ana!, record.address!)?.displayName === "Town desk", "Ana sees the new name", 30_000)
    await ate(() => manager.statuses()[0]?.status === "running", "the bot runs again after the edit", 60_000)

    // Off: stopped, kept in the account state; a restart keeps it off.
    await manager.setEnabled(id, false)
    expect(manager.statuses()[0]).toMatchObject({ status: "off", enabled: false })
    await manager.stopAll()
    const restarted = new LocalBotsManager(host, { fetch: (async () => new Response(feed)) as unknown as typeof fetch, firstDelayMs: 0, log: (l) => lines.push(l) })
    managers.push(restarted)
    await restarted.startAll()
    expect(restarted.statuses()[0]).toMatchObject({ status: "off", enabled: false })
    await restarted.setEnabled(id, true)
    await ate(() => restarted.statuses()[0]?.status === "running", "On starts it again", 60_000)

    // Remove: the bot leaves the channel, its vault and record are gone.
    await restarted.remove(id)
    expect(restarted.statuses()).toEqual([])
    expect(host.vaults.has(id)).toBe(false)
    expect(ana!.vault.contents.localBots).toEqual([])
    await ate(() => !ana!.session.membrosVisiveis(channel).includes(record.address as never), "the bot left the channel", 60_000)
    // No second connect replaced the first one, and the log has no password.
    expect(lines.join("\n")).not.toContain("replaced")
    expect(lines.join("\n")).not.toContain(record.password)
  })

  it("never in the public Orwell community: install refuses before the invite, and nothing stays on the device", async () => {
    const [ana] = await contasDeTeste(server, ["Ana"])
    accounts.push(ana!)
    const publicRoom = `!orwell:${server.casa}`
    await ate(() => ana!.session.commonRoom === publicRoom, "Ana knows the public community")
    const host = hostFor(ana!)
    const manager = new LocalBotsManager(host, { fetch: (async () => new Response("")) as unknown as typeof fetch, firstDelayMs: 0 })
    managers.push(manager)
    await manager.startAll()
    await expect(
      manager.install({ bot: "rss", channel: publicRoom, name: "News", settings: { feeds: [{ url: "https://example.org/feed.xml" }] } }, "never-redeemed"),
    ).rejects.toThrow(OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED)
    expect(manager.statuses()).toEqual([])
    expect(host.vaults.size).toBe(0)
    expect(ana!.vault.contents.localBots ?? []).toEqual([])
  })
})
