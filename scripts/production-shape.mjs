/**
 * The size shape of a server database, as numbers only (A-034).
 *
 * Nothing watched how large the events are: bytes per day and events over
 * 500 KB were known only from manual queries, and the heavy-account test
 * fixtures were picked by hand. This reads a database READ-ONLY and prints one
 * JSON object, with no address, no channel identifier and no content:
 *
 *   {
 *     v: 1, minute,
 *     window: { channels, p50, p95, max },        // bytes of the last 400 events of each channel active in 24 h
 *     days: [{ day, events, bytes, over500k, largest }],  // the last 8 days, day 0 = the last 24 h
 *     members: { channels, p50, p95, max },       // subscriptions per channel
 *     welcomes: { accounts, maxCount, maxBytes }, // pending Welcomes per account
 *     largestCard                                 // the largest stored group info card, in bytes
 *   }
 *
 * The same object is the seed of the heavy-account memory harness, so that
 * fixture follows production. The operator's daily alert on these numbers
 * reads them with the same queries.
 *
 * Usage:
 *   node scripts/production-shape.mjs                  # the local development database
 *   ORWELL_BASE=/path/enclave.sqlite node scripts/production-shape.mjs
 *
 * Local by default (.dev-data/enclave.sqlite). On the server, run it inside the
 * server container against /data/enclave.sqlite, which it opens read-only.
 */
import { existsSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"

export const SHAPE = {
  /** Events per channel in the window: what a catch-up reads for one channel. */
  windowEvents: 400,
  /** An event over this many bytes is a large one. */
  largeBytes: 500 * 1024,
  /** Days of history, day 0 included. */
  days: 8,
  /** Channels counted in `window`: those with an event in the last this many minutes. */
  activeMinutes: 24 * 60,
  /** Pending Welcomes per account, as `welcome.resync` reads them. */
  welcomesPerResync: 200,
}

/** The `p`-th percentile (0 to 100) of `values`, nearest rank; 0 for no values. */
export function percentile(values, p) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]
}

/** p50, p95 and max of a list of numbers, with how many there were. */
export function spread(values) {
  return { channels: values.length, p50: percentile(values, 50), p95: percentile(values, 95), max: values.length === 0 ? 0 : Math.max(...values) }
}

/** The shape, from an open database (`node:sqlite`). Only aggregate numbers leave this function. */
export function readShape(db, nowMinute = Math.floor(Date.now() / 60_000), shape = SHAPE) {
  const active = db
    .prepare("SELECT DISTINCT channel FROM events WHERE received_minute > ?")
    .all(nowMinute - shape.activeMinutes)
    .map((row) => row.channel)
  const windowOf = db.prepare(
    "SELECT COALESCE(SUM(n), 0) AS bytes FROM (SELECT length(ciphertext) AS n FROM events WHERE channel = ? ORDER BY seq DESC LIMIT ?)",
  )
  const windows = active.map((channel) => Number(windowOf.get(channel, shape.windowEvents).bytes))

  const firstDay = nowMinute - shape.days * 1440
  const byDay = new Map()
  for (const row of db
    .prepare(
      `SELECT CAST((? - received_minute) / 1440 AS INTEGER) AS day, COUNT(*) AS events, SUM(length(ciphertext)) AS bytes,
              SUM(length(ciphertext) > ?) AS over500k, MAX(length(ciphertext)) AS largest
         FROM events WHERE received_minute > ? GROUP BY day`,
    )
    .all(nowMinute, shape.largeBytes, firstDay)) {
    byDay.set(Number(row.day), row)
  }
  const days = Array.from({ length: shape.days }, (_, day) => {
    const row = byDay.get(day)
    return {
      day,
      events: Number(row?.events ?? 0),
      bytes: Number(row?.bytes ?? 0),
      over500k: Number(row?.over500k ?? 0),
      largest: Number(row?.largest ?? 0),
    }
  })

  const members = db
    .prepare("SELECT COUNT(*) AS n FROM subscriptions GROUP BY channel")
    .all()
    .map((row) => Number(row.n))

  let accounts = 0
  let maxCount = 0
  let maxBytes = 0
  const welcomesOf = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(b), 0) AS bytes FROM (
       SELECT length(ciphertext) AS b FROM events WHERE recipient = ? AND kind = 'welcome' ORDER BY seq DESC LIMIT ?)`,
  )
  for (const row of db.prepare("SELECT DISTINCT recipient FROM events WHERE kind = 'welcome' AND recipient IS NOT NULL").all()) {
    accounts += 1
    const welcomes = welcomesOf.get(row.recipient, shape.welcomesPerResync)
    maxCount = Math.max(maxCount, Number(welcomes.n))
    maxBytes = Math.max(maxBytes, Number(welcomes.bytes))
  }

  const card = db.prepare("SELECT COALESCE(MAX(length(info)), 0) AS n FROM group_infos").get()

  return {
    v: 1,
    minute: nowMinute,
    window: spread(windows),
    days,
    members: spread(members),
    welcomes: { accounts, maxCount, maxBytes },
    largestCard: Number(card.n),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = process.env.ORWELL_BASE ?? fileURLToPath(new URL("../.dev-data/enclave.sqlite", import.meta.url))
  // A missing database is not created: opening it read-only would fail anyway, with a worse message.
  if (!existsSync(base)) {
    console.error(`No database at ${base}. Set ORWELL_BASE.`)
    process.exit(2)
  }
  const db = new DatabaseSync(base, { readOnly: true })
  try {
    process.stdout.write(`${JSON.stringify(readShape(db))}\n`)
  } finally {
    db.close()
  }
}
