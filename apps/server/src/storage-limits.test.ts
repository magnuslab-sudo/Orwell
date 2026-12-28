import { addMembers, createChannel, generateKeyPackages, rotateEpoch, type GroupSession } from "@enclave/crypto"
import { CAPACIDADE_ENVIO_RECUSADO, fromBase64, generateIdentity, moradaDeSala, toBase64, type ServerFrame } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { createProposal, encodeMlsMessage } from "ts-mls"
import { WebSocket } from "ws"
import { afterEach, describe, expect, it } from "vitest"
import { Cliente, COMMIT_DEPOIS_DO_ECO, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { DiskGuard } from "./disk-guard.js"
import { Gateway, MAX_FRAME_FRAGMENTS } from "./gateway.js"

/** K-1: no kind of frame fills the disk. G-1: a loose proposal never reaches a member. N-2: a frame in dust is refused. */

const MIB = 1024 * 1024
let server: ServidorDeTeste | undefined
const { BYTES_PER_DAY } = Gateway
afterEach(async () => {
  Gateway.BYTES_PER_DAY = BYTES_PER_DAY
  await server?.fechar()
  server = undefined
})

async function member(url: string, home: ServidorDeTeste["casa"]): Promise<{ client: Cliente; channel: string; session: GroupSession; admit: () => Promise<{ commit: Uint8Array; welcome: Uint8Array; address: string }> }> {
  const identity = generateIdentity(home)
  const channel = moradaDeSala(home)
  const client = await Cliente.ligar(url, identity, { capacidades: [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_ENVIO_RECUSADO] })
  client.enviar({ t: "channel.subscribe", channels: [channel] })
  await client.ateAoPong()
  const session = await createChannel(identity, channel)
  const admit = async () => {
    const guest = generateIdentity(home)
    const [pack] = await generateKeyPackages(guest, 1)
    const { commit, welcome } = await addMembers(session, [pack!.publicPackage])
    return { commit, welcome, address: guest.address }
  }
  return { client, channel, session, admit }
}
const count = (frames: ServerFrame[], test: (frame: ServerFrame) => boolean): number => frames.filter(test).length
const stored = (frame: ServerFrame): boolean => frame.t === "channel.event"
const limited = (frame: ServerFrame): boolean => frame.t === "channel.rejected" && frame.reason === "rate-limited" && (frame.retryAfterMs ?? 0) > 0

/** A real commit of the channel with `size` more bytes behind it: the reader takes trailing bytes, as `ts-mls` does. */
const padded = (commit: Uint8Array, size: number): string => toBase64(new Uint8Array(Buffer.concat([commit, randomBytes(size)])))

describe("bytes of commits and Welcomes (K-1)", () => {
  it("share one budget per minute: 20 frames of 5 MiB store at most 64 MiB", async () => {
    server = await levantarServidor()
    const { client, channel, admit } = await member(server.url, server.casa)
    const { welcome, commit, address } = await admit()
    for (let i = 0; i < 20; i++) {
      client.enviar({ t: "channel.send", channel, kind: "welcome", recipient: address as never, ciphertext: padded(welcome, 5 * MIB), ref: `w${i}` })
    }
    const answers = await client.ateAoPong()
    expect(count(answers, limited)).toBe(8)
    expect(server.enclave.gateway.metricasDoDisco().hoje.bytes).toBeLessThanOrEqual(64 * MIB)
    // Same bytes for commits: a padded one waits, and a normal admission still goes through.
    client.enviar({ t: "channel.send", channel, kind: "handshake", ciphertext: padded(commit, 5 * MIB) })
    expect(count(await client.ateAoPong(), limited)).toBe(1)
    client.enviar({ t: "channel.send", channel, kind: "handshake", ciphertext: toBase64(commit), ref: "real" })
    expect(await client.proximoDe("channel.event")).toMatchObject({ ref: "real" })
    client.enviar({ t: "channel.send", channel, kind: "welcome", recipient: address as never, ciphertext: toBase64(welcome) })
    expect(count(await client.ateAoPong(), limited)).toBe(0)
    client.fechar()
  }, 60_000)

  it("a commit above the size of the largest card, or of another channel, or that is not MLS, is refused and not retried", async () => {
    server = await levantarServidor()
    const { client, channel, session } = await member(server.url, server.casa)
    const other = await createChannel(generateIdentity(server.casa), moradaDeSala(server.casa))
    const own = (await rotateEpoch(session)).commits[0]!
    for (const ciphertext of [padded(own, Gateway.HANDSHAKE_MAX_BYTES), toBase64((await rotateEpoch(other)).commits[0]!), toBase64(randomBytes(300))]) {
      client.enviar({ t: "channel.send", channel, kind: "handshake", ciphertext })
      expect(await client.proximoDe("error")).toMatchObject({ code: "bad-frame", fatal: false })
    }
    client.enviar({ t: "channel.send", channel, kind: "handshake", ciphertext: toBase64(own) })
    await client.proximoDe("channel.event")
    client.fechar()
  }, 60_000)

  it("an account has a budget per day, and past it text still goes out", async () => {
    server = await levantarServidor()
    Gateway.BYTES_PER_DAY = 300 * 1024
    const { client, channel, session } = await member(server.url, server.casa)
    const picture = toBase64(randomBytes(100 * 1024))
    for (let i = 0; i < 5; i++) client.enviar({ t: "channel.send", channel, kind: "application", ciphertext: picture })
    const answers = await client.ateAoPong()
    expect(count(answers, stored)).toBe(3)
    expect(count(answers, limited)).toBe(2)
    client.enviar({ t: "channel.send", channel, kind: "application", ciphertext: toBase64(randomBytes(512)) })
    expect(count(await client.ateAoPong(), stored)).toBe(1)
    // A day of pictures does not delay a removal.
    client.enviar({ t: "channel.send", channel, kind: "handshake", ciphertext: padded((await rotateEpoch(session)).commits[0]!, 60 * 1024) })
    expect(count(await client.ateAoPong(), stored)).toBe(1)
    client.fechar()
  }, 60_000)

  it("with the disk low, large frames wait and small ones are stored", async () => {
    server = await levantarServidor({ minFreeDiskBytes: Number.MAX_SAFE_INTEGER })
    const { client, channel } = await member(server.url, server.casa)
    client.enviar({ t: "channel.send", channel, kind: "application", ciphertext: toBase64(randomBytes(100 * 1024)) })
    expect(count(await client.ateAoPong(), limited)).toBe(1)
    client.enviar({ t: "channel.send", channel, kind: "application", ciphertext: toBase64(randomBytes(512)) })
    expect(count(await client.ateAoPong(), stored)).toBe(1)
    client.fechar()
  })

  it("the guard says once that the disk is low, and once that it has room", () => {
    const lines: string[] = []
    let free = 10
    let now = 0
    const guard = new DiskGuard("/", { minFree: 100, readFree: () => free, now: () => now, log: (line) => lines.push(line) })
    expect([guard.low(), guard.low()]).toEqual([true, true])
    free = 1_000
    expect(guard.low()).toBe(true)
    now += DiskGuard.CACHE_MS
    expect([guard.low(), guard.low()]).toEqual([false, false])
    expect(lines).toHaveLength(2)
    const unreadable = new DiskGuard("/", { minFree: 100, readFree: () => { throw new Error("no") } })
    expect(unreadable.low()).toBe(false)
  })
})

describe("a frame that comes in pieces (N-2)", () => {
  async function send(pieces: number): Promise<number | "answered"> {
    const socket = new WebSocket(server!.url)
    await new Promise((ready) => socket.once("open", ready))
    const outcome = new Promise<number | "answered">((resolve) => {
      socket.once("message", () => resolve("answered"))
      socket.once("close", (code) => resolve(code))
    })
    const text = JSON.stringify({ t: "ping" }).padEnd(pieces, " ")
    const each = Math.floor(text.length / pieces)
    for (let i = 0; i < pieces; i++) socket.send(text.slice(i * each, i === pieces - 1 ? undefined : (i + 1) * each), { fin: i === pieces - 1 })
    const result = await outcome
    socket.terminate()
    return result
  }

  it("is read in a few hundred pieces, and refused in dust", async () => {
    server = await levantarServidor()
    expect(await send(300)).toBe("answered")
    expect(await send(MAX_FRAME_FRAGMENTS + 1)).toBe(1008)
  })
})

describe("a loose proposal (G-1)", () => {
  it("is not stored, and the other members never get it", async () => {
    server = await levantarServidor()
    const { client, channel, session, admit } = await member(server.url, server.casa)
    const [stranger] = await generateKeyPackages(generateIdentity(server.casa), 1)
    const proposal = { proposalType: "add", add: { keyPackage: stranger!.publicPackage } } as const
    for (const inTheClear of [true, false]) {
      const loose = toBase64(encodeMlsMessage((await createProposal(session.state, inTheClear, proposal, session.suite)).message))
      for (const kind of ["handshake", "application"] as const) {
        client.enviar({ t: "channel.send", channel, kind, ciphertext: loose })
        expect((await client.ateAoPong()).map((frame) => frame.t)).toEqual(["error"])
      }
    }
    const { commit } = await admit()
    client.enviar({ t: "channel.send", channel, kind: "handshake", ciphertext: toBase64(commit) })
    expect(fromBase64((await client.proximoDe("channel.event")).ciphertext)).toEqual(commit)
    client.fechar()
  }, 60_000)
})
