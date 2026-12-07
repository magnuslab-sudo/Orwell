import { createChannel, rotateEpoch } from "@enclave/crypto"
import { generateIdentity, parseServerName } from "@enclave/protocol"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { buildServer } from "./app.js"
import { RelogioDoArranque } from "./arranque.js"
import { loadConfig } from "./config.js"
import { DatabaseNewerThanCode, openDatabase, SCHEMA_VERSION } from "./db.js"
import { Store } from "./store.js"

/**
 * Server health (1.4.7, U8 and part of U7).
 *
 * The 1.4.5 deploy opened its port after 9.8 s: 4.4 s in `epochs`, 4.8 s in
 * `welcomes`. The welcome prune (at startup and every hour, on the event loop)
 * partitions by `device`, a column the `events_welcomes` index did not hold, so
 * every Welcome row was read from the table. A Welcome carries the ratchet tree
 * (about 200 KB each on production) and `device` sits after the ciphertext:
 * SQLite walks the whole overflow chain to reach it. The covering index
 * answers the prune from the index alone.
 *
 * The epoch scan re-read, at every start, the handshakes of channels where none
 * was a readable commit. It now remembers how far it read (`epoch_scan`).
 *
 * `PRAGMA user_version` now holds the schema version, so an older server refuses a
 * database that a newer one already migrated instead of running on it.
 */

const HOME = parseServerName("enclave.test")

let folder: string
let path: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "enclave-health-"))
  path = join(folder, "enclave.sqlite")
})

afterEach(() => {
  rmSync(folder, { recursive: true, force: true })
})

function plan(db: DatabaseSync, sql: string, ...args: (string | number)[]): string {
  return (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as { detail: string }[]).map((row) => row.detail).join(" | ")
}

describe("the welcome prune reads only an index (U8)", () => {
  it("the prune query uses the covering index events_welcomes_v2", () => {
    const db = openDatabase(path)
    const detail = plan(db, Store.SQL_DOS_WELCOMES_A_PODAR)
    expect(detail).toContain("USING COVERING INDEX events_welcomes_v2")
    db.close()
  })

  it("a database from before the index gets it on open, and the prune keeps what it kept", () => {
    const db = openDatabase(path)
    db.exec("DROP INDEX IF EXISTS events_welcomes_v2")
    db.exec("CREATE INDEX IF NOT EXISTS events_welcomes ON events (recipient, channel, seq) WHERE kind = 'welcome'")
    db.close()

    const reopened = openDatabase(path)
    const names = (reopened.prepare("PRAGMA index_list(events)").all() as { name: string }[]).map((index) => index.name)
    expect(names).toContain("events_welcomes_v2")
    const store = new Store(reopened)
    for (let i = 0; i < 4; i++) {
      reopened
        .prepare("INSERT INTO events (channel, seq, kind, ciphertext, recipient, received_minute, device) VALUES (?, ?, 'welcome', ?, ?, 0, ?)")
        .run("!a:enclave.test", i, new Uint8Array(4), "@ana:enclave.test", "device-one")
    }
    // Two kept per named device.
    expect(store.pruneSupersededWelcomes()).toBe(2)
    expect(store.pendingWelcomes("@ana:enclave.test", 10).map((event) => event.seq)).toEqual([3, 2])
    reopened.close()
  })
})

describe("the schema version (U7)", () => {
  it("a database at user_version 0 (every production database today) is accepted and stamped", () => {
    const old = new DatabaseSync(path)
    old.exec("CREATE TABLE accounts (address TEXT PRIMARY KEY, signing_key BLOB NOT NULL, created_minute INTEGER NOT NULL)")
    expect((old.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(0)
    old.close()

    const db = openDatabase(path)
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION)
    db.close()
    // Idempotent.
    const again = openDatabase(path)
    expect((again.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION)
    again.close()
  })

  it("newer database, older code refuses: the server does not start and the database is not touched", async () => {
    const newer = new DatabaseSync(path)
    newer.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`)
    newer.exec("CREATE TABLE marker (x INTEGER)")
    newer.close()

    expect(() => openDatabase(path)).toThrow(DatabaseNewerThanCode)
    expect(() => openDatabase(path)).toThrow(/schema version/)

    const config = loadConfig({ ENCLAVE_DATA_DIR: folder, ENCLAVE_DB_PATH: path, ENCLAVE_CAMPANHA_GOFUNDME: "" })
    await expect(buildServer(config)).rejects.toThrow(DatabaseNewerThanCode)

    const after = new DatabaseSync(path)
    const tables = (after.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name)
    expect(tables).toEqual(["marker"])
    expect((after.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION + 1)
    after.close()
  })
})

describe("the epoch scan remembers how far it read (U8)", () => {
  function insertRaw(db: DatabaseSync, channel: string, seq: number, bytes: Uint8Array): void {
    db.prepare("INSERT INTO events (channel, seq, kind, ciphertext, recipient, received_minute) VALUES (?, ?, 'handshake', ?, NULL, 0)").run(
      channel,
      seq,
      bytes,
    )
  }

  it("handshakes already read in a channel with no readable commit are not read again; newer ones are", async () => {
    const channel = "!unreadable:enclave.test"
    let group = await createChannel(generateIdentity(HOME), channel)
    const commits: Uint8Array[] = []
    for (let i = 0; i < 2; i++) {
      const rotation = await rotateEpoch(group)
      commits.push(rotation.commits[0] as Uint8Array)
      group = rotation.session
    }

    const db = openDatabase(path)
    const store = new Store(db)
    for (let seq = 0; seq < 3; seq++) insertRaw(db, channel, seq, new TextEncoder().encode(`not a commit ${seq}`))
    expect(store.inicializarEpochs(() => true)).toBe(0)
    expect(store.epochDoCanal(channel)).toBeUndefined()

    // A row below the mark becomes a readable commit. A scan that started over would find it;
    // a scan that remembers does not read it again.
    db.prepare("UPDATE events SET ciphertext = ? WHERE channel = ? AND seq = 1").run(commits[0] as Uint8Array, channel)
    expect(store.inicializarEpochs(() => true)).toBe(0)
    expect(store.epochDoCanal(channel)).toBeUndefined()

    // A handshake after the mark is read: the scan carries on from where it stopped.
    insertRaw(db, channel, 3, commits[0] as Uint8Array)
    expect(store.inicializarEpochs(() => true)).toBe(1)
    expect(store.epochDoCanal(channel)).toBe(1)
    db.close()
  }, 30_000)
})

describe("startup budget on a production-shaped fixture (U8)", () => {
  /*
    Scaled from the production copy of 07/12 (aggregate numbers only): 579 k events,
    1 557 Welcomes of about 200 KB each (314 MB), 3 478 handshakes, 619 channels.
    Here a tenth of the Welcomes at full size, application traffic around them, and a
    channel whose handshakes are not readable commits. The cold-cache numbers on the
    real copy are in the release notes; this keeps the warm budget and the work bound.
  */
  it("a restart opens the port within budget, and the prune and the epoch scan read no ciphertext", async () => {
    const db = openDatabase(path)
    const welcome = new Uint8Array(200 * 1024).fill(7)
    const application = new Uint8Array(2 * 1024).fill(3)
    const insert = db.prepare(
      "INSERT INTO events (channel, seq, kind, ciphertext, recipient, received_minute, device) VALUES (?, ?, ?, ?, ?, 0, ?)",
    )
    db.exec("BEGIN")
    let seq = 0
    for (let i = 0; i < 160; i++) {
      const channel = `!c${i % 40}:enclave.test`
      insert.run(channel, seq++, "welcome", welcome, `@p${i % 25}:enclave.test`, i % 5 === 0 ? `device-${i % 3}` : null)
      for (let j = 0; j < 30; j++) insert.run(channel, seq++, "application", application, null, null)
    }
    for (let i = 0; i < 50; i++) insert.run("!unreadable:enclave.test", seq++, "handshake", application, null, null)
    db.exec("COMMIT")
    db.close()

    const config = loadConfig({ ENCLAVE_DATA_DIR: folder, ENCLAVE_DB_PATH: path, ENCLAVE_CAMPANHA_GOFUNDME: "" })
    const first = await buildServer(config)
    await first.close()

    const lines: string[] = []
    const started = performance.now()
    const second = await buildServer(config, { relogio: new RelogioDoArranque((line) => lines.push(line)) })
    const total = performance.now() - started
    const phase = (name: string): number => Number(new RegExp(`arranque: ${name} (\\d+) ms`).exec(lines.join("\n"))?.[1] ?? NaN)
    await second.close()
    const reader = new DatabaseSync(path, { readOnly: true })
    const detail = plan(reader, Store.SQL_DOS_WELCOMES_A_PODAR)
    const unscanned = reader.prepare(Store.SQL_UNSCANNED_HANDSHAKES).all() as unknown[]
    reader.close()

    expect(detail).toContain("USING COVERING INDEX events_welcomes_v2")
    expect(unscanned).toHaveLength(0)
    expect(phase("epochs")).toBeLessThan(200)
    expect(phase("welcomes")).toBeLessThan(200)
    expect(total).toBeLessThan(2_000)
  }, 60_000)
})
