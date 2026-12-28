import {
  BLOB_HEADER_OFFSET,
  BLOB_HEADER_TOTAL,
  BLOB_PATH,
  CAPACIDADE_BLOB,
  generateIdentity,
  moradaDeSala,
  PROTOCOL_VERSION,
  toBase64,
  type Identity,
} from "@enclave/protocol"
import { createHash, randomBytes } from "node:crypto"
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { Readable } from "node:stream"
import { WebSocket } from "ws"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { conviteComProva } from "../testes/convite-com-prova.js"
import { ArmazemDeBlobs, intervaloPedido } from "./blobs.js"
import { openDatabase } from "./db.js"
import { DiskGuard } from "./disk-guard.js"

/**
 * The blob store (1.3.43, A-058), against a real server on loopback: tokens
 * over the gateway, then HTTP with ranges, resume, quota, class "account" and
 * class "channel", the sweep, and the caps.
 */

let servidor: ServidorDeTeste
let base: string
const abertos: Cliente[] = []

/** The server's clock, moved by the tests that need the sweep. */
let relogio = Date.now()

beforeAll(async () => {
  servidor = await levantarServidor({
    blobs: { ligado: true, tectos: { quotaPorContaBytes: 1024 * 1024, pedacoMaxBytes: 64 * 1024, blobMaxBytes: 900 * 1024, enviosEmCursoPorConta: 2 } },
  })
  const porta = (servidor.enclave.app.server.address() as { port: number }).port
  base = `http://127.0.0.1:${porta}${BLOB_PATH}`
})

afterAll(async () => {
  for (const c of abertos.splice(0)) c.fechar()
  await servidor?.fechar()
})

async function entrar(identidade: Identity = generateIdentity(servidor.casa)): Promise<{ cliente: Cliente; identidade: Identity }> {
  const cliente = await Cliente.ligar(servidor.url, identidade)
  abertos.push(cliente)
  return { cliente, identidade }
}

async function token(cliente: Cliente, canal?: string): Promise<string> {
  cliente.enviar({ t: "blob.token", ...(canal ? { canal } : {}) })
  const frame = await cliente.proximo()
  if (frame.t !== "blob.token.ok") throw new Error(`no token: ${JSON.stringify(frame)}`)
  return frame.token
}

function shaDe(bytes: Uint8Array): string {
  return toBase64(new Uint8Array(createHash("sha256").update(bytes).digest()))
}

function put(sha: string, tk: string, corpo: Uint8Array, total: number, inicio = 0): Promise<Response> {
  return fetch(`${base}/${sha}`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${tk}`,
      "content-type": "application/octet-stream",
      [BLOB_HEADER_TOTAL]: String(total),
      ...(inicio > 0 || corpo.length < total ? { "content-range": `bytes ${inicio}-${inicio + corpo.length - 1}/${total}` } : {}),
    },
    body: corpo,
  })
}

/** Uploads in pieces of the server's piece size. */
async function enviarTudo(sha: string, tk: string, bytes: Uint8Array): Promise<Response> {
  let ultima: Response | null = null
  for (let i = 0; i < bytes.length; i += 64 * 1024) {
    ultima = await put(sha, tk, bytes.subarray(i, Math.min(bytes.length, i + 64 * 1024)), bytes.length, i)
    if (ultima.status !== 202 && ultima.status !== 201) return ultima
  }
  return ultima as Response
}

describe("the blob store over real HTTP", () => {
  it("hello.ok announces the capability", async () => {
    const socket = new WebSocket(servidor.url)
    await new Promise<void>((resolve) => socket.once("open", () => resolve()))
    const ok = new Promise<{ capabilities?: string[] }>((resolve) => socket.once("message", (raw: Buffer) => resolve(JSON.parse(raw.toString()))))
    socket.send(JSON.stringify({ t: "hello", version: PROTOCOL_VERSION }))
    expect((await ok).capabilities).toContain(CAPACIDADE_BLOB)
    socket.close()
  })

  it("an account uploads, and its token reads whole and by ranges; another account sees nothing", async () => {
    const { cliente } = await entrar()
    const tk = await token(cliente)
    const bytes = new Uint8Array(randomBytes(200 * 1024))
    const sha = shaDe(bytes)

    const head0 = await fetch(`${base}/${sha}`, { method: "HEAD", headers: { authorization: `Bearer ${tk}` } })
    expect(head0.status).toBe(404)
    expect(head0.headers.get(BLOB_HEADER_OFFSET)).toBe("0")

    expect((await enviarTudo(sha, tk, bytes)).status).toBe(201)

    const head = await fetch(`${base}/${sha}`, { method: "HEAD", headers: { authorization: `Bearer ${tk}` } })
    expect(head.status).toBe(200)
    expect(head.headers.get("content-length")).toBe(String(bytes.length))

    const inteiro = new Uint8Array(await (await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${tk}` } })).arrayBuffer())
    expect(shaDe(inteiro)).toBe(sha)

    const parte = await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${tk}`, range: "bytes=1000-1999" } })
    expect(parte.status).toBe(206)
    expect(parte.headers.get("content-range")).toBe(`bytes 1000-1999/${bytes.length}`)
    expect(Buffer.from(await parte.arrayBuffer()).equals(Buffer.from(bytes.subarray(1000, 2000)))).toBe(true)

    // A second upload of the same bytes is "already there".
    expect((await put(sha, tk, bytes.subarray(0, 10), bytes.length)).status).toBe(201)

    const { cliente: outro } = await entrar()
    const tkOutro = await token(outro)
    expect((await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${tkOutro}` } })).status).toBe(404)
    expect((await fetch(`${base}/${sha}`, { method: "HEAD", headers: { authorization: `Bearer ${tkOutro}` } })).status).toBe(404)
  })

  it("a cut upload resumes from where the server stands; a piece in the wrong place is told where", async () => {
    const { cliente } = await entrar()
    const tk = await token(cliente)
    const bytes = new Uint8Array(randomBytes(150 * 1024))
    const sha = shaDe(bytes)
    const primeira = await put(sha, tk, bytes.subarray(0, 64 * 1024), bytes.length, 0)
    expect(primeira.status).toBe(202)
    expect(primeira.headers.get(BLOB_HEADER_OFFSET)).toBe(String(64 * 1024))

    // The client "died" and does not know where it was: HEAD says.
    const head = await fetch(`${base}/${sha}`, { method: "HEAD", headers: { authorization: `Bearer ${tk}` } })
    expect(head.status).toBe(404)
    const offset = Number(head.headers.get(BLOB_HEADER_OFFSET))
    expect(offset).toBe(64 * 1024)

    const errada = await put(sha, tk, bytes.subarray(10, 100), bytes.length, 10)
    expect(errada.status).toBe(409)
    expect(errada.headers.get(BLOB_HEADER_OFFSET)).toBe(String(offset))

    expect((await put(sha, tk, bytes.subarray(offset, offset + 64 * 1024), bytes.length, offset)).status).toBe(202)
    expect((await put(sha, tk, bytes.subarray(offset + 64 * 1024), bytes.length, offset + 64 * 1024)).status).toBe(201)
    const lido = new Uint8Array(await (await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${tk}` } })).arrayBuffer())
    expect(shaDe(lido)).toBe(sha)
  })

  it("bytes that do not hash to the address are dropped, and nothing stays on disk", async () => {
    const { cliente } = await entrar()
    const tk = await token(cliente)
    const bytes = new Uint8Array(randomBytes(1000))
    const falso = shaDe(new Uint8Array(randomBytes(10)))
    const r = await put(falso, tk, bytes, bytes.length)
    expect(r.status).toBe(422)
    expect((await fetch(`${base}/${falso}`, { method: "HEAD", headers: { authorization: `Bearer ${tk}` } })).headers.get(BLOB_HEADER_OFFSET)).toBe("0")
    expect(existsSync(join(blobsDir(), falso))).toBe(false)
    expect(readdirSync(join(blobsDir(), "parciais")).some((n) => n.startsWith(falso))).toBe(false)
  })

  it("no token, a made-up token, or a bad address: refused", async () => {
    const sha = shaDe(new Uint8Array([1]))
    expect((await fetch(`${base}/${sha}`)).status).toBe(401)
    expect((await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${toBase64(new Uint8Array(randomBytes(32)))}` } })).status).toBe(401)
    const { cliente } = await entrar()
    const tk = await token(cliente)
    expect((await fetch(`${base}/not-a-sha`, { headers: { authorization: `Bearer ${tk}` } })).status).toBe(400)
  })

  it("the quota per account, the largest blob, and the largest piece", async () => {
    const { cliente } = await entrar()
    const tk = await token(cliente)
    const grande = new Uint8Array(randomBytes(901 * 1024))
    expect((await put(shaDe(grande), tk, grande.subarray(0, 10), grande.length)).status).toBe(413)

    const a = new Uint8Array(randomBytes(600 * 1024))
    expect((await enviarTudo(shaDe(a), tk, a)).status).toBe(201)
    const b = new Uint8Array(randomBytes(600 * 1024))
    const cheia = await put(shaDe(b), tk, b.subarray(0, 64 * 1024), b.length)
    expect(cheia.status).toBe(413)
    expect(await cheia.json()).toEqual({ error: "quota" })

    const { cliente: outro } = await entrar()
    const tk2 = await token(outro)
    const c = new Uint8Array(randomBytes(100 * 1024))
    const pedaco = await put(shaDe(c), tk2, c, c.length)
    expect(pedaco.status).toBe(413)
    expect(await pedaco.json()).toEqual({ error: "piece-too-large" })
    expect(pedaco.headers.get(BLOB_HEADER_OFFSET)).toBe(String(64 * 1024))
  })

  it("class channel: only a seated account gets a token, and every seated member reads", async () => {
    const ana = await entrar()
    const bruno = await entrar()
    const carla = await entrar()
    const canal = moradaDeSala(servidor.casa)
    ana.cliente.enviar({ t: "channel.subscribe", channels: [canal] })
    await ana.cliente.ateAoPong()
    // Bruno is let in as in real use: invite, request, Welcome.
    const convite = conviteComProva()
    ana.cliente.enviar({ t: "invite.create", channel: canal, ...convite.criar, expiresAt: null, maxUses: 1 })
    await ana.cliente.proximoDe("invite.created")
    bruno.cliente.enviar(convite.resgate(bruno.identidade.address))
    await ana.cliente.proximoDe("invite.request")
    ana.cliente.enviar({ t: "channel.send", channel: canal, kind: "welcome", ciphertext: toBase64(new Uint8Array(randomBytes(64))), recipient: bruno.identidade.address })
    await bruno.cliente.proximoDe("channel.event")

    carla.cliente.enviar({ t: "blob.token", canal })
    const recusa = await carla.cliente.proximo()
    expect(recusa).toMatchObject({ t: "blob.rejected", code: "blob-sem-lugar" })

    const tkAna = await token(ana.cliente, canal)
    const bytes = new Uint8Array(randomBytes(5000))
    const sha = shaDe(bytes)
    expect((await put(sha, tkAna, bytes, bytes.length)).status).toBe(201)

    const tkBruno = await token(bruno.cliente, canal)
    expect(shaDe(new Uint8Array(await (await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${tkBruno}` } })).arrayBuffer()))).toBe(sha)
    // A token of class "account" of Bruno does not read the channel's blob, nor does Ana's.
    expect((await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${await token(bruno.cliente)}` } })).status).toBe(404)
    expect((await fetch(`${base}/${sha}`, { headers: { authorization: `Bearer ${await token(ana.cliente)}` } })).status).toBe(404)
  })

  it("the sweep removes expired blobs and their files", async () => {
    const blobs = servidor.enclave.blobs
    if (!blobs) throw new Error("no blob store")
    const { cliente } = await entrar()
    const tk = await token(cliente)
    const bytes = new Uint8Array(randomBytes(3000))
    const sha = shaDe(bytes)
    expect((await put(sha, tk, bytes, bytes.length)).status).toBe(201)
    const parcial = new Uint8Array(randomBytes(70 * 1024))
    expect((await put(shaDe(parcial), tk, parcial.subarray(0, 64 * 1024), parcial.length)).status).toBe(202)
    expect(existsSync(join(blobsDir(), sha))).toBe(true)

    const antes = Date.now
    try {
      relogio = Date.now() + 25 * 3_600_000
      Date.now = () => relogio
      expect(blobs.varrer()).toBeGreaterThanOrEqual(2)
    } finally {
      Date.now = antes
    }
    expect(existsSync(join(blobsDir(), sha))).toBe(false)
    expect(readdirSync(join(blobsDir(), "parciais")).some((n) => n.startsWith(shaDe(parcial)))).toBe(false)
  })

  it("uploads in progress per account are capped", async () => {
    const { cliente } = await entrar()
    const tk = await token(cliente)
    // Three slow uploads: the body streams that never end hold their slot.
    const lentos: { parar: () => void; resposta: Promise<Response> }[] = []
    for (let i = 0; i < 3; i++) {
      const bytes = new Uint8Array(randomBytes(1000))
      let parar = (): void => {}
      const corpo = new ReadableStream<Uint8Array>({
        start(controlo) {
          controlo.enqueue(bytes.subarray(0, 10))
          parar = () => {
            controlo.enqueue(bytes.subarray(10))
            controlo.close()
          }
        },
      })
      const resposta = fetch(`${base}/${shaDe(bytes)}`, {
        method: "PUT",
        headers: { authorization: `Bearer ${tk}`, "content-type": "application/octet-stream", [BLOB_HEADER_TOTAL]: "1000" },
        body: corpo,
        duplex: "half",
      } as RequestInit)
      lentos.push({ parar: () => parar(), resposta })
      await new Promise((r) => setTimeout(r, 150))
    }
    const terceira = await Promise.race([lentos[2]!.resposta, new Promise<null>((r) => setTimeout(() => r(null), 2000))])
    expect(terceira?.status).toBe(429)
    for (const l of lentos.slice(0, 2)) l.parar()
    for (const l of lentos.slice(0, 2)) expect((await l.resposta).status).toBe(201)
  })
})

describe("Range header", () => {
  it("parses the three forms and refuses what does not fit", () => {
    expect(intervaloPedido("bytes=0-9", 100)).toEqual({ inicio: 0, fim: 9 })
    expect(intervaloPedido("bytes=90-", 100)).toEqual({ inicio: 90, fim: 99 })
    expect(intervaloPedido("bytes=-10", 100)).toEqual({ inicio: 90, fim: 99 })
    expect(intervaloPedido("bytes=50-500", 100)).toEqual({ inicio: 50, fim: 99 })
    expect(intervaloPedido("bytes=100-", 100)).toBeNull()
    expect(intervaloPedido("bytes=-", 100)).toBeNull()
    expect(intervaloPedido("items=0-1", 100)).toBeNull()
  })
})

/** The data directory is the database file's. */
function blobsDir(): string {
  return join(dirname(servidor.baseDeDados), "blobs")
}

describe("a disk that refuses the bytes (K-2)", () => {
  const holder = { conta: "@ana:enclave.test", canal: null, expiraEm: Number.MAX_SAFE_INTEGER }
  function store(disk?: DiskGuard): { blobs: ArmazemDeBlobs; parts: string; close: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "enclave-blobs-"))
    const db: DatabaseSync = openDatabase(join(dir, "test.sqlite"))
    const folder = join(dir, "blobs")
    const parts = join(folder, "parciais")
    return {
      blobs: new ArmazemDeBlobs(db, folder, {}, undefined, disk),
      parts,
      close: () => {
        chmodSync(parts, 0o755)
        db.close()
        rmSync(dir, { recursive: true, force: true })
      },
    }
  }

  // An unhandled `error` of the file ended the whole process: here it would fail the run.
  it("answers 507, keeps the server up, and the upload goes on when there is room", async () => {
    const { blobs, parts, close } = store()
    try {
      const bytes = new Uint8Array(randomBytes(300 * 1024))
      const sha = shaDe(bytes)
      const body = (from: number, to: number): Readable => Readable.from([Buffer.from(bytes.subarray(from, to))])
      expect(await blobs.receber(sha, holder, bytes.length, 0, body(0, 100 * 1024))).toMatchObject({ estado: "parcial", recebidos: 100 * 1024 })
      const [partial] = readdirSync(parts)
      chmodSync(join(parts, partial!), 0o444)
      // Three chunks, so the write also waits for a `drain` that never comes.
      const chunks = [0, 1, 2].map((i) => Buffer.from(bytes.subarray((100 + i * 60) * 1024, (160 + i * 60) * 1024)))
      expect(await blobs.receber(sha, holder, bytes.length, 100 * 1024, Readable.from(chunks))).toEqual({
        estado: "recusado",
        codigo: 507,
        razao: "disk-full",
        recebidos: 100 * 1024,
      })
      chmodSync(join(parts, partial!), 0o644)
      expect(await blobs.receber(sha, holder, bytes.length, 100 * 1024, body(100 * 1024, bytes.length))).toEqual({ estado: "completo" })
      expect(blobs.legivel(sha, holder)).not.toBeNull()
    } finally {
      close()
    }
  })

  it("takes no new upload while the disk is low, and finishes the ones it has", async () => {
    let free = 1_000
    let now = 0
    const { blobs, close } = store(new DiskGuard("/", { minFree: 100, readFree: () => free, now: () => (now += DiskGuard.CACHE_MS), log: () => {} }))
    try {
      const bytes = new Uint8Array(randomBytes(2_000))
      const sha = shaDe(bytes)
      const body = (from: number, to: number): Readable => Readable.from([Buffer.from(bytes.subarray(from, to))])
      await blobs.receber(sha, holder, 2_000, 0, body(0, 1_000))
      free = 10
      const other = shaDe(new Uint8Array(randomBytes(9)))
      expect(await blobs.receber(other, holder, 2_000, 0, body(0, 1_000))).toMatchObject({ codigo: 507, razao: "disk-full" })
      expect(await blobs.receber(sha, holder, 2_000, 1_000, body(1_000, 2_000))).toEqual({ estado: "completo" })
    } finally {
      close()
    }
  })
})

/** A store of its own with the server's clock in hand. `reopen` is a restart: the same files, a new process. */
function ownStore(tectos: ConstructorParameters<typeof ArmazemDeBlobs>[2] = {}) {
  const dir = mkdtempSync(join(tmpdir(), "orwell-blobs-own-"))
  const db = openDatabase(join(dir, "test.sqlite"))
  const clock = { now: 1_000_000 }
  const reopen = (): ArmazemDeBlobs => new ArmazemDeBlobs(db, join(dir, "blobs"), tectos, () => clock.now)
  return {
    db,
    clock,
    folder: join(dir, "blobs"),
    reopen,
    blobs: reopen(),
    close: () => {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
const accountOf = (name: string) => ({ conta: `@${name}:test`, canal: null, expiraEm: Number.MAX_SAFE_INTEGER })
const pieces = (bytes: Uint8Array, from = 0, to = bytes.length): Readable => Readable.from([Buffer.from(bytes.subarray(from, to))])

describe("a server that stops at the end of an upload (K-5)", () => {
  it("does not answer complete for a blob with no file: it takes the bytes again", async () => {
    const own = ownStore()
    try {
      const bytes = new Uint8Array(randomBytes(3_000))
      const sha = shaDe(bytes)
      const ana = accountOf("ana")
      // What the server wrote before 1.4.20 when it stopped while hashing, met by a running server and by a new one.
      for (const restart of [false, true]) {
        own.db.prepare("INSERT INTO blobs (sha, dono, canal, total, recebidos, expira) VALUES (?, ?, '', 3000, 3000, ?)").run(sha, ana.conta, own.clock.now + 9_999)
        const blobs = restart ? own.reopen() : own.blobs
        if (restart) expect(own.db.prepare("SELECT COUNT(*) AS n FROM blobs").get()).toEqual({ n: 0 })
        expect(await blobs.receber(sha, ana, 3_000, 0, pieces(bytes))).toEqual({ estado: "completo" })
        expect(blobs.legivel(sha, ana)).not.toBeNull()
        own.db.exec("DELETE FROM blobs")
        rmSync(join(own.folder, sha))
      }
    } finally {
      own.close()
    }
  })

  it("the row is not complete while the hash is not checked, and bytes past the row are written again", async () => {
    const own = ownStore()
    try {
      const bytes = new Uint8Array(randomBytes(3_000))
      const sha = shaDe(bytes)
      const ana = accountOf("ana")
      await own.blobs.receber(sha, ana, 3_000, 0, pieces(bytes, 0, 1_000))
      // The server stopped after the bytes reached the file and before the row moved.
      const [partial] = readdirSync(join(own.folder, "parciais"))
      appendFileSync(join(own.folder, "parciais", partial!), bytes.subarray(1_000, 2_500))
      const blobs = own.reopen()
      expect(blobs.recebidos(sha, ana)).toBe(1_000)
      expect(await blobs.receber(sha, ana, 3_000, 1_000, pieces(bytes, 1_000))).toEqual({ estado: "completo" })

      // More bytes than declared: refused, and the next upload is checked all the same.
      const junk = new Uint8Array(randomBytes(500))
      const other = shaDe(new Uint8Array(randomBytes(4)))
      expect(await blobs.receber(other, ana, 400, 0, pieces(junk))).toMatchObject({ codigo: 413, recebidos: 0 })
      expect(await blobs.receber(other, ana, 400, 0, pieces(junk, 0, 400))).toMatchObject({ codigo: 422 })
    } finally {
      own.close()
    }
  })
})

describe("what one account may cost", () => {
  it("16 unfinished uploads; the next empty one is refused, until one ends or expires (R1-55)", async () => {
    const own = ownStore()
    try {
      const start = (name: string, bytes: Uint8Array, to = 0) => own.blobs.receber(shaDe(bytes), accountOf(name), bytes.length, 0, pieces(bytes, 0, to))
      const uploads = Array.from({ length: 17 }, () => new Uint8Array(randomBytes(64)))
      for (const bytes of uploads.slice(0, 16)) expect(await start("ana", bytes)).toMatchObject({ estado: "parcial" })
      expect(await start("ana", uploads[16]!)).toMatchObject({ codigo: 429, razao: "too-many-uploads" })
      expect(await start("rui", uploads[16]!)).toMatchObject({ estado: "parcial" })
      expect(await start("ana", uploads[0]!, 64)).toEqual({ estado: "completo" })
      expect(await start("ana", uploads[16]!)).toMatchObject({ estado: "parcial" })
      own.clock.now += own.blobs.tectos.parcialMs + 1
      expect(await start("ana", new Uint8Array(randomBytes(64)))).toMatchObject({ estado: "parcial" })
    } finally {
      own.close()
    }
  })

  it("downloads of one hour are capped by account, and a blob larger than the cap still comes once (K-3)", () => {
    const own = ownStore({ downloadPerAccountPerHourBytes: 1_000 })
    try {
      expect(own.blobs.waitToDownload("@ana:test", 600)).toBe(0)
      own.clock.now += 60_000
      expect(own.blobs.waitToDownload("@ana:test", 600)).toBe(3_540_000)
      expect(own.blobs.waitToDownload("@ana:test", 400)).toBe(0)
      expect(own.blobs.waitToDownload("@rui:test", 5_000)).toBe(0)
      own.clock.now += 3_540_000
      expect(own.blobs.waitToDownload("@ana:test", 600)).toBe(0)
    } finally {
      own.close()
    }
  })

  it("over the cap the route answers 429 with retry-after, whole or by range (K-3)", async () => {
    const small = await levantarServidor({ blobs: { ligado: true, tectos: { downloadPerAccountPerHourBytes: 5_000 } } })
    try {
      const url = `http://127.0.0.1:${(small.enclave.app.server.address() as { port: number }).port}${BLOB_PATH}`
      const cliente = await Cliente.ligar(small.url, generateIdentity(small.casa))
      const tk = await token(cliente)
      const bytes = new Uint8Array(randomBytes(4_000))
      const headers = { authorization: `Bearer ${tk}` }
      const put = await fetch(`${url}/${shaDe(bytes)}`, { method: "PUT", headers: { ...headers, "content-type": "application/octet-stream", [BLOB_HEADER_TOTAL]: "4000" }, body: bytes })
      expect(put.status).toBe(201)
      expect((await fetch(`${url}/${shaDe(bytes)}`, { headers })).status).toBe(200)
      for (const range of [undefined, "bytes=0-1999"]) {
        const refused = await fetch(`${url}/${shaDe(bytes)}`, { headers: { ...headers, ...(range ? { range } : {}) } })
        expect(refused.status).toBe(429)
        expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(3_000)
      }
      expect((await fetch(`${url}/${shaDe(bytes)}`, { headers: { ...headers, range: "bytes=0-99" } })).status).toBe(206)
      cliente.fechar()
    } finally {
      await small.fechar()
    }
  })
})
