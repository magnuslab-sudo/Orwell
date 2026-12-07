import { toBase64 } from "@enclave/protocol"
import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { Readable } from "node:stream"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ArmazemDeBlobs, TECTOS_DOS_BLOBS, type DonoDoToken } from "./blobs.js"
import { openDatabase } from "./db.js"

/**
 * Blob accounting on received bytes (1.4.7, U17).
 *
 * The quota and the disk ceiling summed the size each upload DECLARED. An upload
 * that declared 512 MiB and sent nothing held 512 MiB for 24 hours: about 40 accounts
 * could fill the 20 GiB ceiling with empty uploads, and every real upload got
 * `disk-full`. Now what counts is what the server holds, and an upload that stops
 * sending is dropped after a short time.
 */

const MIB = 1024 * 1024

let folder: string
let db: DatabaseSync
let now: number

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "enclave-blob-accounting-"))
  db = openDatabase(join(folder, "enclave.sqlite"))
  now = 1_800_000_000_000
})

afterEach(() => {
  db.close()
  rmSync(folder, { recursive: true, force: true })
})

function store(caps: Partial<typeof TECTOS_DOS_BLOBS> = {}): ArmazemDeBlobs {
  return new ArmazemDeBlobs(
    db,
    join(folder, "blobs"),
    { quotaPorContaBytes: MIB, blobMaxBytes: MIB, pedacoMaxBytes: MIB, discoMaxBytes: 40 * MIB, enviosEmCursoPorConta: 4, ...caps },
    () => now,
  )
}

function owner(i: number): DonoDoToken {
  return { conta: `@p${i}:enclave.test`, canal: null, expiraEm: now + 3_600_000 }
}

function shaOf(bytes: Uint8Array): string {
  return toBase64(new Uint8Array(createHash("sha256").update(bytes).digest()))
}

describe("blob accounting on received bytes (U17)", () => {
  it("40 declared-only uploads (zero bytes sent) do not block a real upload", async () => {
    const blobs = store()
    for (let i = 0; i < 40; i++) {
      const declared = new Uint8Array(randomBytes(32))
      const answer = await blobs.receber(shaOf(declared), owner(i), MIB, 0, Readable.from([]))
      expect(answer).toEqual({ estado: "parcial", recebidos: 0 })
    }
    const real = new Uint8Array(randomBytes(100 * 1024))
    expect(await blobs.receber(shaOf(real), owner(40), real.length, 0, Readable.from([Buffer.from(real)]))).toEqual({ estado: "completo" })
  })

  it("bytes actually received still count: the disk ceiling and the quota hold", async () => {
    const blobs = store({ discoMaxBytes: 3 * MIB })
    // Three accounts each send 900 KiB of a 1 MiB upload.
    for (let i = 0; i < 3; i++) {
      const bytes = new Uint8Array(randomBytes(MIB))
      const answer = await blobs.receber(shaOf(bytes), owner(i), MIB, 0, Readable.from([Buffer.from(bytes.subarray(0, 900 * 1024))]))
      expect(answer).toEqual({ estado: "parcial", recebidos: 900 * 1024 })
    }
    const late = new Uint8Array(randomBytes(400 * 1024))
    expect(await blobs.receber(shaOf(late), owner(3), late.length, 0, Readable.from([Buffer.from(late)]))).toMatchObject({
      estado: "recusado",
      codigo: 507,
      razao: "disk-full",
    })
    // The quota of one account: 900 KiB held, a new 200 KiB upload does not fit in 1 MiB.
    const more = new Uint8Array(randomBytes(200 * 1024))
    expect(await blobs.receber(shaOf(more), owner(0), more.length, 0, Readable.from([Buffer.from(more)]))).toMatchObject({
      estado: "recusado",
      codigo: 413,
      razao: "quota",
    })
  })

  it("a partial upload that stops sending is dropped after a short time; one that keeps sending lives; a complete blob keeps 24 h", async () => {
    const blobs = store()
    const idle = new Uint8Array(randomBytes(200 * 1024))
    const busy = new Uint8Array(randomBytes(200 * 1024))
    const done = new Uint8Array(randomBytes(10 * 1024))
    await blobs.receber(shaOf(idle), owner(0), idle.length, 0, Readable.from([Buffer.from(idle.subarray(0, 1000))]))
    await blobs.receber(shaOf(busy), owner(1), busy.length, 0, Readable.from([Buffer.from(busy.subarray(0, 1000))]))
    expect(await blobs.receber(shaOf(done), owner(2), done.length, 0, Readable.from([Buffer.from(done)]))).toEqual({ estado: "completo" })

    now += TECTOS_DOS_BLOBS.parcialMs - 60_000
    expect(await blobs.receber(shaOf(busy), owner(1), busy.length, 1000, Readable.from([Buffer.from(busy.subarray(1000, 2000))]))).toEqual({
      estado: "parcial",
      recebidos: 2000,
    })
    now += 2 * 60_000
    expect(blobs.varrer()).toBe(1)
    expect(blobs.recebidos(shaOf(idle), owner(0))).toBe(0)
    expect(blobs.recebidos(shaOf(busy), owner(1))).toBe(2000)
    expect(blobs.legivel(shaOf(done), owner(2))).not.toBeNull()

    expect(TECTOS_DOS_BLOBS.parcialMs).toBeLessThanOrEqual(3_600_000)
    now += 22 * 3_600_000
    expect(blobs.legivel(shaOf(done), owner(2))).not.toBeNull()
  })
})
