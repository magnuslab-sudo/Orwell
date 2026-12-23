import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { openDatabase } from "./db.js"

/**
 * What the server deletes must leave the b-tree pages of the file. With
 * `secure_delete` off, SQLite only unlinks the cell and the bytes stay readable in
 * the file and in every backup of it.
 */
describe("the database deletes for real", () => {
  let folder = ""
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true })
  })

  it("opens with secure_delete in FAST mode", () => {
    folder = mkdtempSync(join(tmpdir(), "enclave-secure-delete-"))
    const db = openDatabase(join(folder, "a.sqlite"))
    expect((db.prepare("PRAGMA secure_delete").get() as { secure_delete: number }).secure_delete).toBe(2)
    db.close()
  })

  it("a deleted row's bytes are no longer in the file", () => {
    folder = mkdtempSync(join(tmpdir(), "enclave-secure-delete-"))
    const path = join(folder, "b.sqlite")
    const db = openDatabase(path)
    const MARKER = "MARKER-7f3a9c21-deleted-row-must-not-stay"
    db.exec("CREATE TABLE secure_delete_probe (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
    const insert = db.prepare("INSERT INTO secure_delete_probe (body) VALUES (?)")
    for (let i = 0; i < 50; i++) insert.run(`${MARKER}-${i}`)
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    expect(readFileSync(path).includes(MARKER)).toBe(true)
    // Rows 2, 4, ... hold the bodies -1, -3, ...: half of each page goes, the pages stay in the b-tree.
    db.exec("DELETE FROM secure_delete_probe WHERE id % 2 = 0")
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    const bytes = readFileSync(path).toString("latin1")
    const held = (i: number): boolean => new RegExp(`${MARKER}-${i}(?!\\d)`).test(bytes)
    for (let i = 1; i < 50; i += 2) expect(held(i), `deleted body ${i}`).toBe(false)
    for (let i = 0; i < 50; i += 2) expect(held(i), `kept body ${i}`).toBe(true)
    db.close()
  })
})
