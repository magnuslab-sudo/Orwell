import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { localBotsOfTheMainProcess } from "./local-bots.js"

/**
 * The desktop host of the bots on this device: it follows the person's vault.
 * Signed out (locked), it lists and starts nothing; another account on the
 * same computer reads its own vault and its own folder.
 */

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const RECORD = {
  id: "b1",
  entry: { bot: "uptime", channel: "!c:example.org", rooms: [], name: "Status", runtime: "local", settings: { checks: [{ name: "Site", url: "https://example.org/", intervalSeconds: 60, timeoutMs: 10_000, failuresBeforeDown: 3, successesBeforeUp: 1 }] } },
  password: "secret",
  createdAt: 0,
  state: {},
}

function fakes(records: unknown[], off: string[] = []) {
  const vault = {
    unlocked: true,
    contents: { localBots: records, homeserver: "example.org" } as { localBots: unknown[]; homeserver: string },
    update: async (mutate: (contents: { localBots: unknown[] }) => void) => mutate(vault.contents),
  }
  const session = { preferencias: () => ({ "bots.off": JSON.stringify(off) }), definirPreferencia: async () => {} }
  return { vault, session }
}

describe("deleting the account on the desktop (M-2)", () => {
  it("the folder of its bots goes, and the folder of another account stays", () => {
    const root = mkdtempSync(join(tmpdir(), "local-bots-"))
    folders.push(root)
    for (const account of ["a", "b"]) {
      mkdirSync(join(root, account))
      writeFileSync(join(root, account, "b1.orwv"), "x")
    }
    const { vault, session } = fakes([])
    localBotsOfTheMainProcess(vault as never, session as never, "1.4.6", () => join(root, "a")).deleteFolder()
    expect(existsSync(join(root, "a"))).toBe(false)
    expect(existsSync(join(root, "b", "b1.orwv"))).toBe(true)
  })

  it("the bots leave before the vault that holds their keys is destroyed", () => {
    const source = readFileSync(join(__dirname, "index.ts"), "utf8")
    const handler = source.slice(source.indexOf("const destroyActiveAccount"))
    const order = ["leaveBeforeDeletingTheAccount(session, localBots.manager, reach)", "await vault.destroy()", "localBots.deleteFolder()", "contas.esquecerActiva()"].map((part) => handler.indexOf(part))
    expect(order.every((at) => at > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
})

describe("the desktop host of the bots on this device", () => {
  it("signed out: lists no bot and starts none", async () => {
    const root = mkdtempSync(join(tmpdir(), "local-bots-"))
    folders.push(root)
    const { vault, session } = fakes([RECORD])
    const bots = localBotsOfTheMainProcess(vault as never, session as never, "1.4.6", () => join(root, "a"))
    expect((await bots.port.list()).map((b) => b.id)).toEqual(["b1"])
    vault.unlocked = false
    expect(await bots.port.list()).toEqual([])
    expect(await bots.port.start()).toEqual({ ok: false })
    expect(bots.manager.started).toBe(false)
  })

  it("an Off bot stays off when the app opens: it is not even opened", async () => {
    const root = mkdtempSync(join(tmpdir(), "local-bots-"))
    folders.push(root)
    const { vault, session } = fakes([RECORD], ["b1"])
    const bots = localBotsOfTheMainProcess(vault as never, session as never, "1.4.6", () => join(root, "a"))
    expect(await bots.port.start()).toEqual({ ok: true })
    expect(await bots.port.list()).toEqual([{ id: "b1", bot: "uptime", name: "Status", channel: "!c:example.org", status: "off", enabled: false }])
    await bots.manager.stopAll()
  })

  it("another account on the computer: its own vault lists only its own bots", async () => {
    const root = mkdtempSync(join(tmpdir(), "local-bots-"))
    folders.push(root)
    let active = "a"
    const first = fakes([RECORD])
    const bots = localBotsOfTheMainProcess(first.vault as never, first.session as never, "1.4.6", () => join(root, active))
    await bots.manager.stopAll()
    // "Switch account": the person's vault is now the other account's.
    active = "b"
    first.vault.contents.localBots = []
    expect(await bots.port.list()).toEqual([])
  })
})
