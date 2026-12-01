import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
// @ts-expect-error A plain ES module script, with no types.
import { percentile, readShape } from "../../../scripts/production-shape.mjs"
import { openDatabase } from "./db.js"

/**
 * A-034: the size shape of production, as numbers only (`scripts/production-shape.mjs`),
 * read from a seeded database with the server's real schema.
 */

const AGORA = 29_000_000
let dir: string
let db: DatabaseSync

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enclave-shape-"))
  db = openDatabase(join(dir, "test.sqlite"))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

function evento(channel: string, seq: number, bytes: number, minuto: number, kind = "application", recipient: string | null = null): void {
  db.prepare("INSERT INTO events (channel, seq, kind, ciphertext, recipient, received_minute) VALUES (?, ?, ?, ?, ?, ?)").run(
    channel,
    seq,
    kind,
    new Uint8Array(bytes),
    recipient,
    minuto,
  )
}

describe("production shape", () => {
  it("percentile is nearest rank", () => {
    expect(percentile([], 50)).toBe(0)
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10)
  })

  it("a seeded database gives the expected window percentiles, days, members, Welcomes and card", () => {
    // Ten active channels: channel i holds i + 1 events of 1000 bytes.
    for (let c = 0; c < 10; c++) for (let s = 0; s <= c; s++) evento(`!c${c}:x`, s, 1000, AGORA - 10)
    // A quiet channel (last event three days ago) is not in the window, but is in its day.
    evento("!quieto:x", 0, 600 * 1024, AGORA - 3 * 1440 - 5)
    // Two large events today.
    evento("!c9:x", 100, 700 * 1024, AGORA - 30)
    evento("!c9:x", 101, 501 * 1024, AGORA - 31)
    // Welcomes: one account with three, another with one.
    for (let i = 0; i < 3; i++) evento("!w:x", 10 + i, 2000, AGORA - 20, "welcome", "@ana:x")
    evento("!w:x", 20, 5000, AGORA - 20, "welcome", "@rui:x")
    // Members: one channel with 4 subscribers, one with 1.
    for (const quem of ["@a:x", "@b:x", "@c:x", "@d:x"]) db.prepare("INSERT INTO subscriptions (channel, address) VALUES (?, ?)").run("!c0:x", quem)
    db.prepare("INSERT INTO subscriptions (channel, address) VALUES (?, ?)").run("!c1:x", "@a:x")
    db.prepare("INSERT INTO group_infos (channel, info, at_minute) VALUES (?, ?, ?)").run("!c0:x", new Uint8Array(3000), AGORA)

    const forma = readShape(db, AGORA)
    // Windows: 1000 to 10000 bytes for c0..c9 (c9 also has 1.2 MB of large events), plus !w:x (four Welcomes).
    expect(forma.window.channels).toBe(11)
    expect(forma.window.max).toBe(10_000 + 700 * 1024 + 501 * 1024)
    expect(forma.window.p50).toBe(6000)
    expect(forma.days).toHaveLength(8)
    expect(forma.days[0]).toEqual({ day: 0, events: 55 + 2 + 4, bytes: 55_000 + 1201 * 1024 + 11_000, over500k: 2, largest: 700 * 1024 })
    expect(forma.days[3]).toMatchObject({ events: 1, over500k: 1 })
    expect(forma.members).toEqual({ channels: 2, p50: 1, p95: 4, max: 4 })
    expect(forma.welcomes).toEqual({ accounts: 2, maxCount: 3, maxBytes: 6000 })
    expect(forma.largestCard).toBe(3000)
    // Numbers only: no address and no channel anywhere in the output.
    expect(JSON.stringify(forma)).not.toMatch(/[@!]/)
  })
})
