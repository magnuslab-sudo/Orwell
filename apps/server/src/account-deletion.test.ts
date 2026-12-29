import { CAPACIDADE_ACCOUNT_DELETE, generateIdentity, moradaDeSala, signDeviceManifest, toBase64 } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it } from "vitest"
import { Cliente, contasDeTeste, desligarContas, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { openDatabase } from "./db.js"
import { Store } from "./store.js"

/**
 * A deleted account leaves the server (M-4). Until 1.4.20 the server kept for ever the address,
 * the public key, the signed list of devices and the last day of use of an account nobody has.
 */

let server: ServidorDeTeste | undefined
afterEach(async () => {
  await server?.fechar()
  server = undefined
})

const today = Math.floor(Date.now() / 86_400_000)

/** Every table that has a row with this address in some column, read from the schema itself. */
function tablesWith(path: string, address: string): string[] {
  const db = new DatabaseSync(path, { readOnly: true })
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name)
  const found = tables.filter((table) => {
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((row) => row.name)
    return columns.some((column) => db.prepare(`SELECT 1 FROM ${table} WHERE CAST(${column} AS TEXT) LIKE ? LIMIT 1`).get(`%${address}%`) !== undefined)
  })
  db.close()
  return found.sort()
}

describe("a deleted account", () => {
  it("leaves every table 30 days later, except who first made a channel; a login in between cancels it", async () => {
    server = await levantarServidor()
    const { store } = server.enclave
    const ana = generateIdentity(server.casa)
    const rui = generateIdentity(server.casa)
    const canal = moradaDeSala(server.casa)
    const enter = async (): Promise<Cliente> => {
      const client = await Cliente.ligarComCadeia((server as ServidorDeTeste).url, ana)
      await client.ateAoPong()
      return client
    }
    let client = await enter()
    client.enviar({
      t: "manifest.publish",
      manifest: signDeviceManifest(ana.signingPrivateKey, { address: ana.address, version: 1, devices: [{ deviceKey: ana.deviceSigningPublicKey, addedAt: 1 }], signedAt: 1 }),
    })
    await client.proximoDe("manifest.published")
    client.enviar({ t: "channel.subscribe", channels: [canal] })
    await client.ateAoPong()
    store.publishKeyPackages(ana.address, [new Uint8Array([1])], false, ana.deviceSigningPublicKey)
    const other = await Cliente.ligar(server.url, rui)

    client.enviar({ t: "account.delete" })
    expect(await client.proximoDe("account.deleting")).toEqual({ t: "account.deleting", days: 30 })
    // Another device of the account signs in: it is still used.
    client.fechar()
    client = await enter()
    expect(store.sweepDeletedAccounts(undefined, today + 60)).toBe(0)

    client.enviar({ t: "account.delete" })
    await client.proximoDe("account.deleting")
    expect(store.sweepDeletedAccounts(undefined, today + 29)).toBe(0)
    // A device that stayed connected all along never signs in again: the sweep sees it, and that cancels too.
    expect(store.sweepDeletedAccounts((address) => server!.enclave.gateway.isSignedIn(address), today + 1)).toBe(0)
    expect(store.sweepDeletedAccounts(undefined, today + 60)).toBe(0)
    client.enviar({ t: "account.delete" })
    await client.proximoDe("account.deleting")
    client.fechar()
    expect(tablesWith(server.baseDeDados, ana.address)).toContain("device_manifests")
    // A leave of the public room that never reached the server (R3-06).
    const db = new DatabaseSync(server.baseDeDados)
    const deviceKey = toBase64(ana.deviceSigningPublicKey)
    db.prepare("INSERT OR IGNORE INTO public_members (canal, address, minuto) VALUES ('#sala:s', ?, 1)").run(ana.address)
    db.prepare("INSERT OR REPLACE INTO public_counters (canal, device_key, ultimo) VALUES ('#sala:s', ?, 7)").run(deviceKey)
    expect(store.sweepDeletedAccounts(undefined, today + 31)).toBe(1)
    expect(db.prepare("SELECT 1 FROM public_counters WHERE device_key = ?").all(deviceKey)).toEqual([])
    db.close()
    expect(tablesWith(server.baseDeDados, ana.address).filter((table) => table !== "channel_claims")).toEqual([])
    expect(tablesWith(server.baseDeDados, rui.address)).toContain("accounts")
    other.fechar()

    // The same person comes back later: a new account at the same address.
    client = await enter()
    expect(store.signingKeyOf(ana.address)).toBeDefined()
    client.fechar()
  }, 30_000)

  it("the app's own deletion tells the server, with channels and without", async () => {
    server = await levantarServidor()
    const accounts = await contasDeTeste(server, ["Ana", "Rui"], { salaComum: false })
    try {
      await accounts[0]!.session.createSpace(moradaDeSala(server.casa), [], "Books")
      for (const account of accounts) await account.session.prepareAccountDeletion()
      const db = new DatabaseSync(server.baseDeDados, { readOnly: true })
      const marked = (db.prepare("SELECT address, at_day FROM account_deletions").all() as { address: string; at_day: number }[]).sort((a, b) => (a.address < b.address ? -1 : 1))
      db.close()
      expect(marked).toEqual(accounts.map((a) => ({ address: a.address, at_day: today })).sort((a, b) => (a.address < b.address ? -1 : 1)))
    } finally {
      desligarContas(accounts)
    }
  }, 60_000)

  it("a suspended account and a revoked device are not forgotten", () => {
    const db = openDatabase(":memory:")
    const store = new Store(db)
    const address = "@ana:test"
    store.registerOrVerifyAccount(address, new Uint8Array(32))
    db.prepare("INSERT INTO revoked_devices (address, device_key, revoked_minute) VALUES (?, 'k', 1)").run(address)
    store.suspender(address, null)
    store.markAccountDeleted(address, today - 40)
    expect(store.sweepDeletedAccounts()).toBe(0)
    store.levantar(address)
    expect(store.sweepDeletedAccounts()).toBe(1)
    expect(store.signingKeyOf(address)).toBeUndefined()
    expect(store.isDeviceRevoked(address, "k")).toBe(true)
    db.close()
  })

  it("a device that stays connected keeps its last-use day current (R3-02)", async () => {
    server = await levantarServidor()
    const { store, gateway } = server.enclave
    const [ana, rui] = [generateIdentity(server.casa), generateIdentity(server.casa)]
    const connected = await Cliente.ligarComCadeia(server.url, ana)
    const gone = await Cliente.ligarComCadeia(server.url, rui)
    await connected.ateAoPong()
    await gone.ateAoPong()
    gone.fechar()
    await expect.poll(() => gateway.isSignedIn(rui.address)).toBe(false)
    const db = new DatabaseSync(server.baseDeDados)
    db.prepare("UPDATE devices SET last_seen_day = ?").run(today - 20)
    db.close()
    store.touchDevices(gateway.signedInDevices())
    expect(store.lastSeenOf(ana.address).map((device) => device.day)).toEqual([Math.floor(Date.now() / 86_400_000)])
    expect(store.lastSeenOf(rui.address).map((device) => device.day)).toEqual([today - 20])
    connected.fechar()
  }, 30_000)

  it("a client learns from hello.ok that this server does it", async () => {
    server = await levantarServidor()
    const { socket, hello } = await Cliente.withoutAccount(server.url).then(async (c) => {
      c.enviar({ t: "hello", version: 1, capabilities: [] })
      return { socket: c, hello: await c.proximoDe("hello.ok") }
    })
    expect(hello.capabilities).toContain(CAPACIDADE_ACCOUNT_DELETE)
    socket.fechar()
  })
})
