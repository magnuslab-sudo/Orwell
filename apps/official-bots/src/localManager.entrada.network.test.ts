import { Session, Vault } from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { CofreEmMemoria, ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../server/testes/cliente-de-teste.js"
import { LocalBotsManager, seatFromPerson, type LocalBotRecord, type LocalBotsHost } from "./localManager.js"

/**
 * A bot joins its community at once (12/2026).
 *
 * A person saw "Waiting for a member to let it in" after adding a bot. The
 * person's device is online and makes the bot account, so it seats the bot in
 * the same gesture, the same way an invite by address seats a person: no link,
 * no request, no wait for any member. And a bot that was let in after the wait
 * started must leave "waiting" on its own.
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

function hostFor(person: ContaDeTeste, comSeat: boolean): LocalBotsHost {
  const vaults = new Map<string, CofreEmMemoria>()
  return {
    offIds: () => [],
    setOffIds: async () => {},
    readRecords: () => (person.vault.contents.localBots ?? []) as LocalBotRecord[],
    writeRecords: (records) => person.vault.update((contents) => void (contents.localBots = records)),
    vaultBackend: (id) => {
      if (!vaults.has(id)) vaults.set(id, new CofreEmMemoria())
      return vaults.get(id)!
    },
    deleteVault: async (id) => void vaults.delete(id),
    newVault: (backend) => new Vault(backend),
    newSession: (vault) => new Session(vault, { versaoDaApp: "1.4.8" }),
    server: () => server.casa,
    ...(comSeat ? { seat: seatFromPerson(person.session) } : {}),
  }
}

const RSS = (channel: string) => ({ bot: "rss" as const, channel, rooms: ["feeds"], name: "Town news", settings: { feeds: [{ url: "https://example.org/feed.xml", intervalMinutes: 5 }] } })
const FEED = (async () => new Response("<rss><channel><title>T</title></channel></rss>")) as unknown as typeof fetch

async function comunidade(ana: ContaDeTeste): Promise<string> {
  const channel = moradaDeSala(server.casa)
  await ana.session.createSpaceChannel(channel, "News")
  await ate(() => ana.session.founderOf(channel) === ana.address, "Ana founds the channel")
  await ana.session.upsertRoom(channel, { room: "feeds", name: "feeds", kind: "text" })
  return channel
}

describe("a bot entra logo na comunidade", { timeout: 180_000 }, () => {
  it("o aparelho de quem instala senta o bot: é membro logo a seguir, sem link e sem ninguém à espera", async () => {
    const [ana] = await contasDeTeste(server, ["Ana"], { salaComum: false })
    accounts.push(ana!)
    const channel = await comunidade(ana!)
    const manager = new LocalBotsManager(hostFor(ana!, true), { fetch: FEED, firstDelayMs: 0 })
    managers.push(manager)
    await manager.startAll()
    const vistos = new Set<string>()
    manager.onChange((s) => vistos.add(s[0]?.status ?? ""))
    const resgatesAntes = (await ana!.session.listInvites(channel)).length

    const id = await manager.install(RSS(channel), "")
    const record = (ana!.vault.contents.localBots as LocalBotRecord[]).find((r) => r.id === id)!
    // A member right after setup: the install resolves with the bot in the tree.
    expect(ana!.session.membrosVisiveis(channel)).toContain(record.address)
    // No link was minted for it.
    expect((await ana!.session.listInvites(channel)).length).toBe(resgatesAntes)
    // Ana goes away: nobody of the community is online, and the bot runs.
    ana!.session.disconnect()
    await ate(() => manager.statuses()[0]?.status === "running", "the bot runs with nobody else online", 60_000)
    // It never said it was waiting for a member.
    expect(vistos.has("waiting")).toBe(false)
  })

  it("um bot que esperou e depois entrou deixa de dizer que espera", async () => {
    const [ana] = await contasDeTeste(server, ["Ana"], { salaComum: false })
    accounts.push(ana!)
    const channel = await comunidade(ana!)
    // An old host (no `seat`): the link path, with a wait shorter than the admission.
    const manager = new LocalBotsManager(hostFor(ana!, false), { fetch: FEED, firstDelayMs: 0, admitTimeoutMs: 1 })
    managers.push(manager)
    await manager.startAll()
    const { longa } = await ana!.session.criarConvite(channel, { maxUses: 1 })
    await manager.install(RSS(channel), longa)
    await ate(() => manager.statuses()[0]?.status === "running", "the bot leaves waiting once it is in", 60_000)
  })
})
