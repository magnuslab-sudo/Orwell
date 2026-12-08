import { describe, expect, it, vi } from "vitest"
import { LocalBotsManager, type LocalBotRecord, type LocalBotsHost } from "./localManager.js"
import { localBotsPort } from "./localPort.js"
import { OFFICIAL_BOT_NEEDS_DESKTOP } from "@enclave/protocol"

/** A host whose vaults and sessions are never reached: these tests stop at the gate. */
function host(records: LocalBotRecord[] = [], account: { off: string[] } = { off: [] }): LocalBotsHost {
  return {
    offIds: () => account.off,
    setOffIds: async (ids) => void (account.off = ids),
    readRecords: () => records,
    writeRecords: vi.fn(async () => {}),
    vaultBackend: () => {
      throw new Error("not reached")
    },
    deleteVault: vi.fn(async () => {}),
    newVault: () => {
      throw new Error("not reached")
    },
    newSession: () => {
      throw new Error("not reached")
    },
    server: () => "example.org",
  }
}

const RECORD: LocalBotRecord = {
  id: "b1",
  entry: { bot: "uptime", channel: "!c:example.org", rooms: [], name: "Status", runtime: "local", settings: { checks: [{ name: "Site", url: "https://example.org/", intervalSeconds: 60, timeoutMs: 10_000, failuresBeforeDown: 3, successesBeforeUp: 1 }] } },
  password: "secret",
  createdAt: 0,
  state: {},
}

describe("the bots port", () => {
  it("multi-tab rule: a tab that does not own the vault starts nothing, installs nothing, removes nothing", async () => {
    const manager = new LocalBotsManager(host([RECORD]), { log: () => {} })
    const port = localBotsPort(manager, () => false)
    expect(await port.start()).toEqual({ ok: false })
    expect(await port.install({}, "invite")).toEqual({ ok: false })
    expect(await port.remove("b1")).toEqual({ ok: false })
    expect(manager.started).toBe(false)
    expect(await port.list()).toEqual([{ id: "b1", bot: "uptime", name: "Status", channel: "!c:example.org", status: "stopped", enabled: true }])
    expect(await port.setEnabled("b1", false)).toEqual({ ok: false })
  })

  it("the owning tab starts the bots; a bot that cannot open says error, with the message for the code", async () => {
    const manager = new LocalBotsManager(host([RECORD]), { log: () => {} })
    const port = localBotsPort(manager, () => true)
    const seen: string[] = []
    port.on((statuses) => seen.push(statuses[0]!.status))
    expect(await port.start()).toEqual({ ok: true })
    expect(manager.started).toBe(true)
    expect(seen).toContain("starting")
    expect((await port.list())[0]).toMatchObject({ status: "error", error: "not reached" })
    await manager.stopAll()
    expect((await port.list())[0]!.status).toBe("stopped")
  })

  it("Off stays off across a restart, and the account state holds it; On starts the bot again", async () => {
    const account = { off: [] as string[] }
    const first = localBotsPort(new LocalBotsManager(host([RECORD], account), { log: () => {} }), () => true)
    expect(await first.setEnabled("b1", false)).toEqual({ ok: true })
    expect(account.off).toEqual(["b1"])
    expect((await first.list())[0]).toMatchObject({ status: "off", enabled: false })
    // The app closes and opens again: a new manager, the same account state.
    const manager = new LocalBotsManager(host([RECORD], account), { log: () => {} })
    const again = localBotsPort(manager, () => true)
    expect(await again.start()).toEqual({ ok: true })
    // An off bot is not opened at all (this host's vault throws if it were).
    expect((await again.list())[0]).toMatchObject({ status: "off", enabled: false })
    await again.setEnabled("b1", true)
    expect(account.off).toEqual([])
    // On: it starts (and this host's vault cannot open, so it says error).
    expect((await again.list())[0]).toMatchObject({ status: "error", enabled: true })
    await manager.stopAll()
  })

  it("sign out: a locked vault lists no bots and starts none; another account on the device never sees them", async () => {
    let unlocked = true
    const records = [RECORD]
    const signedIn: LocalBotsHost = { ...host(records), readRecords: () => (unlocked ? records : []) }
    const manager = new LocalBotsManager(signedIn, { log: () => {} })
    await manager.startAll()
    expect(manager.statuses()).toHaveLength(1)
    // Sign out: the bridges stop the bots, then the vault locks.
    await manager.stopAll()
    unlocked = false
    expect(manager.started).toBe(false)
    expect(manager.statuses()).toEqual([])
    // Another account on the same device: its own vault, its own (empty) list.
    const other = new LocalBotsManager(host([]), { log: () => {} })
    await other.startAll()
    expect(other.statuses()).toEqual([])
  })

  it("in a browser (no network for bots), a bot that reads the web is refused; the welcome bot is not", async () => {
    const manager = new LocalBotsManager(host(), { log: () => {} })
    const port = localBotsPort(manager, () => true, { network: false })
    expect(port.network).toBe(false)
    await expect(port.install({ bot: "rss", channel: "!c:example.org", name: "News", settings: { feeds: [{ url: "https://example.org/f" }] } }, "invite")).rejects.toThrow(OFFICIAL_BOT_NEEDS_DESKTOP)
    await expect(port.update("b1", { bot: "uptime", channel: "!c:example.org", name: "S", settings: { checks: [{ name: "S", url: "https://example.org/" }] } })).rejects.toThrow(OFFICIAL_BOT_NEEDS_DESKTOP)
    // The welcome bot reads nothing outside Orwell: it passes the gate (and stops here at the host, which is not reached).
    await expect(port.install({ bot: "welcome", channel: "!c:example.org", name: "W", settings: { welcomeText: "Hi" } }, "invite")).rejects.toThrow("not reached")
    expect(localBotsPort(manager, () => true).network).toBe(true)
  })
})

