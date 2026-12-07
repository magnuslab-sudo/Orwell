import { ClientFrame, generateIdentity, PAIR_PAYLOAD_MAX_CHARS, PROTOCOL_VERSION, sign, toBase64, fromBase64 } from "@enclave/protocol"
import { Receiver, WebSocket } from "ws"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { MAX_FRAME_BYTES, PRE_AUTH_MAX_FRAME_BYTES } from "./gateway.js"

/**
 * The frame cap before authentication (1.4.7, U24).
 *
 * The socket took frames of 12 MiB from anyone, before any proof of who they are:
 * a connection that never logs in could make the server buffer and parse 12 MiB per
 * frame. Before `auth.ok` the cap is now 64 KiB; after it, the 12 MiB stay (a post
 * with photos needs them).
 */

let server: ServidorDeTeste

beforeAll(async () => {
  server = await levantarServidor()
})

afterAll(async () => {
  await server?.fechar()
})

interface Raw {
  socket: WebSocket
  frames: { t: string; [key: string]: unknown }[]
  closed: Promise<{ code: number; reason: string }>
  next: (t: string) => Promise<{ t: string; [key: string]: unknown }>
}

async function open(): Promise<Raw> {
  const socket = new WebSocket(server.url)
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve())
    socket.once("error", reject)
  })
  const frames: Raw["frames"] = []
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    socket.once("close", (code: number, reason: Buffer) => resolve({ code, reason: reason.toString() })),
  )
  socket.on("message", (raw: Buffer) => frames.push(JSON.parse(raw.toString("utf8"))))
  socket.on("error", () => {})
  const next = async (t: string): Promise<Raw["frames"][number]> => {
    for (let i = 0; i < 200; i++) {
      const index = frames.findIndex((frame) => frame.t === t)
      if (index >= 0) return frames.splice(index, 1)[0] as Raw["frames"][number]
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`no ${t}: ${JSON.stringify(frames.map((frame) => frame.t))}`)
  }
  return { socket, frames, closed, next }
}

describe("the frame cap before authentication (U24)", () => {
  it("is 64 KiB, and after login the cap stays 12 MiB", () => {
    expect(PRE_AUTH_MAX_FRAME_BYTES).toBe(64 * 1024)
    expect(MAX_FRAME_BYTES).toBe(12 * 1024 * 1024)
  })

  it("the socket reader still has the per-connection field the gateway sets (a ws upgrade that drops it fails here)", () => {
    const receiver = new Receiver({ maxPayload: 1234 }) as unknown as { _maxPayload?: unknown }
    expect(receiver._maxPayload).toBe(1234)
  })

  it("a 100 KiB frame before authentication is refused: the connection closes with 1009 (message too big)", async () => {
    const raw = await open()
    raw.socket.send(JSON.stringify({ t: "hello", version: PROTOCOL_VERSION, capabilities: ["x".repeat(100 * 1024)] }))
    const { code } = await raw.closed
    expect(code).toBe(1009)
  })

  it("after a hello, a 100 KiB frame before auth.finish is refused the same way", async () => {
    const raw = await open()
    raw.socket.send(JSON.stringify({ t: "hello", version: PROTOCOL_VERSION }))
    await raw.next("hello.ok")
    raw.socket.send(JSON.stringify({ t: "auth.begin", address: "@x:localhost", signingKey: "A".repeat(100 * 1024) }))
    expect((await raw.closed).code).toBe(1009)
  })

  it("an authenticated connection still sends a 100 KiB frame", async () => {
    const identity = generateIdentity(server.casa)
    const raw = await open()
    raw.socket.send(JSON.stringify({ t: "hello", version: PROTOCOL_VERSION }))
    await raw.next("hello.ok")
    raw.socket.send(JSON.stringify({ t: "auth.begin", address: identity.address, signingKey: toBase64(identity.signingPublicKey) }))
    const challenge = await raw.next("auth.challenge")
    raw.socket.send(JSON.stringify({ t: "auth.finish", signature: toBase64(sign(identity, fromBase64(challenge.nonce as string))) }))
    await raw.next("auth.ok")
    // A large frame the server parses and answers (an unknown channel: refused, not closed).
    raw.socket.send(JSON.stringify({ t: "channel.subscribe", channels: Array.from({ length: 500 }, (_, i) => `!${"c".repeat(200)}${i}:localhost`) }))
    raw.socket.send(JSON.stringify({ t: "ping" }))
    await raw.next("pong")
    expect(raw.socket.readyState).toBe(WebSocket.OPEN)
    raw.socket.close()
  })

  it("the largest legitimate pre-auth frames fit with room to spare (measured)", () => {
    const b64 = (bytes: number): string => "A".repeat(Math.ceil((bytes * 4) / 3))
    const largest: Record<string, unknown> = {
      hello: { t: "hello", version: PROTOCOL_VERSION, capabilities: Array.from({ length: 32 }, () => "c".repeat(64)), versao: "9".repeat(32) },
      "auth.begin": { t: "auth.begin", address: `@${"a".repeat(253)}`, signingKey: b64(32), accountKey: b64(32), deviceCert: b64(64) },
      // Registration: a new account with the invite code, the proof of work and the community invite, all at their schema maximum.
      "auth.finish": {
        t: "auth.finish",
        signature: b64(64),
        posse: 2_147_483_647,
        assumirPosse: "p".repeat(64),
        conviteDeRegisto: "R".repeat(64),
        provaDeTrabalho: { desafio: "d".repeat(200), nonce: "z".repeat(16) },
        conviteDeComunidade: { codeHash: "h".repeat(64), prova: "q".repeat(128) },
      },
      // Pairing: the largest payload the schema lets through a box.
      "pair.send": { t: "pair.send", pairId: "p".repeat(22), payload: "P".repeat(PAIR_PAYLOAD_MAX_CHARS) },
      "pair.code.open": { t: "pair.code.open", nameplate: "23", pairId: "p".repeat(22) },
    }
    const sizes: Record<string, number> = {}
    for (const [name, frame] of Object.entries(largest)) {
      expect(ClientFrame.safeParse(frame).success, name).toBe(true)
      sizes[name] = Buffer.byteLength(JSON.stringify(frame))
    }
    const biggest = Math.max(...Object.values(sizes))
    // pair.send is the largest, about 8.3 KiB: under an eighth of the cap.
    expect(biggest).toBe(sizes["pair.send"])
    expect(biggest * 7).toBeLessThan(PRE_AUTH_MAX_FRAME_BYTES)
  })
})
