import { abrirBot, iniciarBot, type Bot } from "@enclave/bot"
import { OfficialBotsFile, moradaDeSala } from "@enclave/protocol"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../server/testes/cliente-de-teste.js"
import { memoryStore } from "./state.js"
import { startHost } from "./runner.js"
import { communityFromSession, startLocalBots } from "./session.js"
import type { RunningPlugin } from "./plugin.js"

/**
 * The official bots against a real, disposable server (the repo's harness, on
 * loopback). The feed is a fake `fetch`: no test reaches the internet. Nothing
 * here touches a production server or its public room.
 */

const PASSWORD = "official-bots-test-password"
let server: ServidorDeTeste
const folders: string[] = []
const accounts: ContaDeTeste[] = []
const bots: Bot[] = []
const hosts: RunningPlugin[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterAll(async () => {
  for (const host of hosts.splice(0)) await host.stop()
  for (const bot of bots.splice(0)) await bot.fechar()
  desligarContas(accounts.splice(0))
  await server?.fechar()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const lines = (account: ContaDeTeste, channel: string) =>
  (account.vault.contents.history[channel] ?? []).map((m) => {
    const payload = m.payload as { t?: string; id?: string; body?: unknown; room?: unknown; mentions?: unknown }
    return { t: payload.t, id: payload.id, body: String(payload.body ?? ""), room: payload.room, mentions: payload.mentions as string[] | undefined, sender: m.sender }
  })

describe("the official bots, on a real server", { timeout: 240_000 }, () => {
  it("RSS posts a new item; welcome greets a new member, posts the rules, and gives the role on the reaction", async () => {
    const [ana, bea] = await contasDeTeste(server, ["Ana", "Bea"], { salaComum: false })
    accounts.push(ana!, bea!)
    const channel = moradaDeSala(server.casa)
    await ana!.session.createSpaceChannel(channel, "Team")
    await ate(() => ana!.session.founderOf(channel) === ana!.address, "Ana founds the channel")
    await ana!.session.upsertRoom(channel, { room: "lobby", name: "lobby", kind: "text" })
    await ana!.session.defineRole(channel, { role: "member", name: "Member", powers: [] })
    await ate(() => ana!.session.rolesOf(channel).some((r) => r.role === "member"), "the role exists")
    const { longa } = await ana!.session.criarConvite(channel)

    const folder = mkdtempSync(join(tmpdir(), "official-bots-test-"))
    folders.push(folder)
    const made = await iniciarBot({ pasta: folder, convite: longa, nome: "Helper", palavraPasse: PASSWORD, registar: () => {} })
    expect(made.dentro).toBe(true)
    // The owner makes the bot an administrator, so it may give the role.
    await ana!.session.assignRole(channel, made.address, true)

    const bot = await abrirBot({ pasta: folder, palavraPasse: PASSWORD, registar: () => {} })
    bots.push(bot)
    await ate(() => bot.estado().ligado && bot.session.channels.includes(channel), "the bot is online in the channel", 30_000)
    await ate(() => bot.session.rolesFor(channel, made.address).includes("admin"), "the bot sees its admin role", 30_000)

    let feed = `<rss><channel><title>News</title><item><title>Old</title><link>https://example.org/1</link><guid>1</guid></item></channel></rss>`
    const fakeFetch = (async () => new Response(feed)) as unknown as typeof fetch
    const file = OfficialBotsFile.parse({
      version: 1,
      bots: [
        { bot: "welcome", channel, rooms: ["lobby"], name: "Helper", settings: { welcomeText: "Welcome, {member}!", rulesText: "Be kind.", role: "member" } },
        { bot: "rss", channel, rooms: ["lobby"], name: "Helper", settings: { feeds: [{ url: "https://example.org/feed.xml", intervalMinutes: 5 }] } },
      ],
    })
    const log: string[] = []
    const store = memoryStore()
    const host = startHost({ file, outlet: bot, store, community: communityFromSession(bot.session, made.address), fetch: fakeFetch, firstDelayMs: 0, log: (l) => log.push(l) })
    hosts.push(host)

    // The rules, once, in the lobby.
    await ate(() => lines(ana!, channel).some((m) => m.body.startsWith("Be kind.") && m.room === "lobby"), "Ana reads the rules", 30_000)
    const rules = lines(ana!, channel).find((m) => m.body.startsWith("Be kind."))!
    expect(rules.sender).toBe(made.address)

    // Bea joins: Ana lets her in, the bot greets her with a mention.
    const invite = await ana!.session.criarConvite(channel)
    await bea!.session.redeemInvite(invite.longa)
    await ate(() => bea!.session.spaceMeta(channel) !== null, "Bea is in", 30_000)
    await ate(() => lines(ana!, channel).some((m) => m.body === `Welcome, @${bea!.address}!`), "the bot greets Bea", 30_000)
    expect(lines(ana!, channel).find((m) => m.body.startsWith("Welcome"))!.mentions).toEqual([bea!.address])

    // The rules come again after her, and the old copy goes: one rules message on every device (1.4.21).
    const current = () => lines(bea!, channel).find((m) => m.body.startsWith("Be kind.") && m.id !== rules.id)
    await ate(() => current() !== undefined, "Bea has the rules message", 30_000)
    const deleted = () => (ana!.vault.contents.estadoDoCanal?.[channel] ?? []).some((m) => m.sender === made.address && m.payload.t === "redact" && m.payload.target === rules.id)
    await ate(deleted, "the old copy is deleted", 30_000)

    // Bea accepts the rules: the bot gives her the role, and Ana sees it.
    await bea!.session.reactToMessage(channel, current()!.id!, "✅")
    await ate(() => ana!.session.rolesFor(channel, bea!.address).includes("member"), "Bea has the member role", 30_000)

    // A new feed item reaches the room; the old one never did.
    feed = feed.replace("<item>", `<item><title>Roads open</title><link>https://example.org/2</link><guid>2</guid></item><item>`)
    // The next read is 5 min away: a fresh host with the same state reads now.
    await host.stop()
    hosts.pop()
    expect(store.data[`rss:${channel}:lobby/feed:https://example.org/feed.xml`]).toMatchObject({ seen: ["1"] })
    hosts.push(startHost({ file: { version: 1, bots: [file.bots[1]!] }, outlet: bot, store, fetch: fakeFetch, firstDelayMs: 0, log: (l) => log.push(l) }))
    await ate(() => lines(ana!, channel).some((m) => m.body === "News: Roads open\nhttps://example.org/2"), "the new item arrives", 30_000)
    expect(lines(ana!, channel).some((m) => m.body.includes("Old"))).toBe(false)

    // The log holds no message text and no address of a member.
    const all = log.join("\n")
    for (const secret of ["Be kind", "Roads open", bea!.address, PASSWORD]) expect(all).not.toContain(secret)
  })
  it("the same plugins run on a plain client session (Run on this device)", async () => {
    const [ana, carla] = await contasDeTeste(server, ["Ana", "Carla"], { salaComum: false })
    accounts.push(ana!, carla!)
    const channel = moradaDeSala(server.casa)
    await ana!.session.createSpaceChannel(channel, "Ops")
    await ate(() => ana!.session.founderOf(channel) === ana!.address, "Ana founds the channel")
    const { longa } = await ana!.session.criarConvite(channel)
    await carla!.session.redeemInvite(longa)
    await ate(() => carla!.session.spaceMeta(channel) !== null, "Carla, the bot account of this device, is in", 30_000)
    const file = OfficialBotsFile.parse({
      version: 1,
      bots: [{ bot: "uptime", channel, name: "Status", settings: { checks: [{ name: "Site", url: "https://example.org/", failuresBeforeDown: 1 }] } }],
    })
    const local = startLocalBots({
      session: carla!.session,
      self: carla!.address,
      file,
      store: memoryStore(),
      fetch: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch,
      firstDelayMs: 0,
      log: () => {},
    })
    hosts.push(local)
    await ate(() => lines(ana!, channel).some((m) => m.body === "Down: Site (https://example.org/). HTTP 503, 1 failed checks in a row." && m.sender === carla!.address), "Ana reads the alert", 30_000)
  })

  it("welcome under the 1.4.7 roles: a bot with a delegated role gives a role below it, never one above it", async () => {
    const [ana, dino] = await contasDeTeste(server, ["Ana", "Dino"], { salaComum: false })
    accounts.push(ana!, dino!)
    const channel = moradaDeSala(server.casa)
    await ana!.session.createSpaceChannel(channel, "Club")
    await ate(() => ana!.session.founderOf(channel) === ana!.address, "Ana founds the channel")
    // Sparse ranks (1.4.7): Elder above Helpers above Member. Helpers manage roles below them.
    await ana!.session.defineRole(channel, { role: "member", name: "Member", powers: [], rank: 10 })
    await ana!.session.defineRole(channel, { role: "helpers", name: "Helpers", powers: ["gerircargos"], rank: 20 })
    await ana!.session.defineRole(channel, { role: "elder", name: "Elder", powers: [], rank: 30 })
    await ate(() => ana!.session.rolesOf(channel).filter((r) => ["member", "helpers", "elder"].includes(r.role)).length === 3, "the roles exist")
    const { longa } = await ana!.session.criarConvite(channel)

    const folder = mkdtempSync(join(tmpdir(), "official-bots-test-"))
    folders.push(folder)
    const made = await iniciarBot({ pasta: folder, convite: longa, nome: "Greeter", palavraPasse: PASSWORD, registar: () => {} })
    expect(made.dentro).toBe(true)
    const bot = await abrirBot({ pasta: folder, palavraPasse: PASSWORD, registar: () => {} })
    bots.push(bot)
    await ate(() => bot.estado().ligado && bot.session.channels.includes(channel), "the bot is online in the channel", 30_000)
    await ana!.session.assignRoles(channel, made.address, ["helpers"])
    await ate(() => bot.session.rolesFor(channel, made.address).includes("helpers"), "the bot sees its role", 30_000)
    // Every leaf reads the permissions model: the delegation is on, for the bot too.
    await ate(() => bot.session.delegacaoDeCargos(channel), "role delegation is on", 30_000)
    expect(bot.session.mayManageRole(channel, "member")).toBe(true)
    expect(bot.session.mayManageRole(channel, "elder")).toBe(false)

    const log: string[] = []
    const settings = (role: string) => ({ welcomeText: "Hi {member}", rulesText: `Rules for ${role}.`, role })
    const file = OfficialBotsFile.parse({
      version: 1,
      bots: [
        { bot: "welcome", channel, name: "Greeter", settings: settings("member") },
        { bot: "welcome", channel, rooms: ["elders"], name: "Greeter", settings: settings("elder") },
      ],
    })
    await ana!.session.upsertRoom(channel, { room: "elders", name: "elders", kind: "text" })
    await ate(() => bot.session.roomsOf(channel).some((r) => r.room === "elders"), "the bot sees the elders room", 30_000)
    const host = startHost({ file, outlet: bot, store: memoryStore(), community: communityFromSession(bot.session, made.address), fetch: (async () => new Response("")) as unknown as typeof fetch, firstDelayMs: 0, log: (l) => log.push(l) })
    hosts.push(host)
    await ate(() => lines(ana!, channel).filter((m) => m.body.startsWith("Rules for")).length === 2, "both rules messages are out", 30_000)

    const invite = await ana!.session.criarConvite(channel)
    await dino!.session.redeemInvite(invite.longa)
    await ate(() => dino!.session.spaceMeta(channel) !== null, "Dino is in", 30_000)
    const rulesOf = (role: string) => lines(dino!, channel).find((m) => m.body.startsWith(`Rules for ${role}.`))
    await ate(() => rulesOf("member") !== undefined && rulesOf("elder") !== undefined, "Dino has both rules messages", 30_000)
    await dino!.session.reactToMessage(channel, rulesOf("member")!.id!, "✅")
    await dino!.session.reactToMessage(channel, rulesOf("elder")!.id!, "✅")
    await ate(() => ana!.session.rolesFor(channel, dino!.address).includes("member"), "Dino has the member role", 30_000)
    await ate(() => log.some((l) => l.includes("welcome: the bot could not give the role")), "the bot says once it could not give Elder", 30_000)
    // The role above the bot never arrives, on any device; Founder and Everyone stay where they are.
    expect(ana!.session.rolesFor(channel, dino!.address)).not.toContain("elder")
    expect(log.filter((l) => l.includes("welcome: the bot could not give the role"))).toHaveLength(1)
    expect(ana!.session.founderOf(channel)).toBe(ana!.address)
  })
})
