import { Session, Vault } from "@enclave/client-core"
import { moradaDeSala } from "@enclave/protocol"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { CofreEmMemoria, ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../server/testes/cliente-de-teste.js"
import { LocalBotsManager, leaveBeforeDeletingTheAccount, seatFromPerson, type LocalBotRecord, type LocalBotsHost } from "./localManager.js"

/**
 * A bot that goes leaves its community (K-9 and M-2, 1.4.20): removed without a
 * connection, it leaves when the connection returns, also after a restart; and
 * deleting the account takes every bot out before the account goes.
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

const vaultsOf = new Map<string, CofreEmMemoria>()
/** The cable of the bots: out, no bot session connects. */
let cable = true

class CabledSession extends Session {
  override connect(): Promise<void> {
    return cable ? super.connect() : Promise.reject(new Error("no network"))
  }
}

function hostFor(person: ContaDeTeste, over: Partial<LocalBotsHost> = {}): LocalBotsHost {
  return {
    offIds: () => [],
    setOffIds: async () => {},
    readRecords: () => (person.vault.unlocked ? ((person.vault.contents.localBots ?? []) as LocalBotRecord[]) : []),
    writeRecords: (records) => person.vault.update((contents) => void (contents.localBots = records)),
    vaultBackend: (id) => {
      if (!vaultsOf.has(id)) vaultsOf.set(id, new CofreEmMemoria())
      return vaultsOf.get(id)!
    },
    deleteVault: async (id) => void vaultsOf.delete(id),
    newVault: (backend) => new Vault(backend),
    newSession: (vault) => new CabledSession(vault, { versaoDaApp: "1.4.20" }),
    server: () => server.casa,
    seat: seatFromPerson(person.session),
    ...over,
  }
}

const RSS = (channel: string) => ({ bot: "rss" as const, channel, rooms: ["feeds"], name: "Town news", settings: { feeds: [{ url: "https://example.org/feed.xml", intervalMinutes: 5 }] } })
const FEED = (async () => new Response("<rss><channel><title>T</title></channel></rss>")) as unknown as typeof fetch
const managerFor = (host: LocalBotsHost): LocalBotsManager => {
  const manager = new LocalBotsManager(host, { fetch: FEED, firstDelayMs: 0, leaveTimeoutMs: 1_500, leaveRetryMs: 200, log: () => {} })
  managers.push(manager)
  return manager
}

async function community(ana: ContaDeTeste): Promise<string> {
  const channel = moradaDeSala(server.casa)
  await ana.session.createSpaceChannel(channel, "News")
  await ate(() => ana.session.founderOf(channel) === ana.address, "Ana founds the channel")
  await ana.session.upsertRoom(channel, { room: "feeds", name: "feeds", kind: "text" })
  return channel
}

async function withBot(): Promise<{ ana: ContaDeTeste; channel: string; host: LocalBotsHost; manager: LocalBotsManager; id: string; address: string }> {
  cable = true
  const [ana] = await contasDeTeste(server, ["Ana"], { salaComum: false })
  accounts.push(ana!)
  const channel = await community(ana!)
  const host = hostFor(ana!)
  const manager = managerFor(host)
  await manager.startAll()
  const id = await manager.install(RSS(channel), "")
  await ate(() => manager.statuses()[0]?.status === "running", "the bot runs", 60_000)
  const address = (ana!.vault.contents.localBots as LocalBotRecord[])[0]!.address!
  expect(ana!.session.membrosVisiveis(channel)).toContain(address)
  return { ana: ana!, channel, host, manager, id, address }
}
const isMember = (ana: ContaDeTeste, channel: string, address: string): boolean => ana.session.membrosVisiveis(channel).includes(address as never)

describe("a bot that goes leaves its community", { timeout: 180_000 }, () => {
  it("removed without a connection: out of the list at once, and out of the community when the connection returns (K-9)", async () => {
    const { ana, channel, manager, id, address } = await withBot()
    await manager.setEnabled(id, false)
    cable = false
    await manager.remove(id)
    expect(manager.statuses()).toEqual([])
    // Its keys stay: only its own account can ask to leave.
    expect(vaultsOf.has(id)).toBe(true)
    expect(isMember(ana, channel, address)).toBe(true)

    cable = true
    await ate(() => !isMember(ana, channel, address), "the bot left", 60_000)
    await ate(() => !vaultsOf.has(id) && (ana.vault.contents.localBots ?? []).length === 0, "its vault and record are gone", 30_000)
  })

  it("the app closes before the connection returns: the next start finishes, and never runs the bot (K-9)", async () => {
    const { ana, channel, host, manager, id, address } = await withBot()
    await manager.setEnabled(id, false)
    cable = false
    await manager.remove(id)
    await manager.stopAll()
    cable = true
    expect(isMember(ana, channel, address)).toBe(true)

    const next = managerFor(host)
    const seen: string[] = []
    next.onChange((statuses) => seen.push(...statuses.map((s) => s.status)))
    await next.startAll()
    await ate(() => !isMember(ana, channel, address), "the bot left after the restart", 60_000)
    await ate(() => !vaultsOf.has(id) && (ana.vault.contents.localBots ?? []).length === 0, "nothing stays", 30_000)
    expect(seen).toEqual([])
  })

  it("an install that fails after the seat does not leave the bot in the community (K-9)", async () => {
    cable = true
    const [ana] = await contasDeTeste(server, ["Ana"], { salaComum: false })
    accounts.push(ana!)
    const channel = await community(ana!)
    const seat = seatFromPerson(ana!.session)
    let address = ""
    const manager = managerFor(
      hostFor(ana!, {
        seat: async (where, who) => {
          await seat(where, who)
          address = who
          throw new Error("the answer was lost")
        },
      }),
    )
    await manager.startAll()
    await expect(manager.install(RSS(channel), "")).rejects.toThrow("the answer was lost")
    expect(manager.statuses()).toEqual([])
    expect(address).not.toBe("")
    await ate(() => !isMember(ana!, channel, address), "the bot left", 60_000)
    await ate(() => (ana!.vault.contents.localBots ?? []).length === 0, "nothing stays", 30_000)
  })

  it("deleting the account: every bot leaves and stops, its vault goes, and the bots of the next account start (M-2)", async () => {
    const { ana, channel, manager, id, address } = await withBot()
    let personLeft = false
    await leaveBeforeDeletingTheAccount(
      {
        connection: "online",
        checkAccountDeletion: async () => {},
        prepareAccountDeletion: async () => {
          // The person's device is still a member here: it saw the bot leave.
          await ate(() => !isMember(ana, channel, address), "the bot left first", 60_000)
          personLeft = true
        },
      },
      manager,
    )
    expect(personLeft).toBe(true)
    expect(vaultsOf.has(id)).toBe(false)
    expect(ana.vault.contents.localBots).toEqual([])
    expect(manager.statuses()).toEqual([])
    // Another account on the same device: `startAll` is not a no-op any more.
    expect(manager.started).toBe(false)
  })

  it("a bot that cannot leave keeps the account the first time, and does not hold it the second (M-2)", async () => {
    const { manager, id } = await withBot()
    await manager.setEnabled(id, false)
    cable = false
    await expect(manager.removeAll()).rejects.toMatchObject({ message: "could not leave every channel, account kept", cause: { canais: 1 } })
    expect(vaultsOf.has(id)).toBe(true)
    await manager.removeAll()
    expect(vaultsOf.has(id)).toBe(false)
    cable = true
  })

  it("offline, the person's own refusal comes first and no bot goes (M-2)", async () => {
    let removed = 0
    const person = { connection: "offline" as const, checkAccountDeletion: async () => {}, prepareAccountDeletion: async () => Promise.reject(new Error("could not leave every channel, account kept")) }
    await expect(leaveBeforeDeletingTheAccount(person, { removeAll: async () => void removed++ })).rejects.toThrow("account kept")
    expect(removed).toBe(0)
  })

  it("the only device with the account key: refused before any bot goes, and the choice is handed on", async () => {
    let removed = 0
    const asked: string[] = []
    const bots = { removeAll: async () => void removed++ }
    const person = (refuse: boolean) => ({
      connection: "online" as const,
      checkAccountDeletion: async (reach?: string) => {
        asked.push(`check ${reach}`)
        if (refuse) throw new Error("device-replace-last-key")
      },
      prepareAccountDeletion: async (reach?: string) => void asked.push(`leave ${reach}`),
    })
    await expect(leaveBeforeDeletingTheAccount(person(true), bots)).rejects.toThrow("device-replace-last-key")
    expect(removed).toBe(0)
    await leaveBeforeDeletingTheAccount(person(false), bots, "everywhere")
    expect(removed).toBe(1)
    expect(asked).toEqual(["check device", "check everywhere", "leave everywhere"])
  })
})
