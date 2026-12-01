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
import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { WebSocket } from "ws"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { conviteComProva } from "../testes/convite-com-prova.js"
import { intervaloPedido } from "./blobs.js"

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
