import { generateIdentity, moradaDeSala } from "@enclave/protocol"
import { createHash } from "node:crypto"
import { createSocket } from "node:dgram"
import * as mediasoup from "mediasoup"
import { afterEach, describe, expect, it } from "vitest"
import { ate, Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { MotorDeMedia } from "./media.js"

/**
 * N-1 and D-6: a packet must not kill the media worker, and a worker that dies for
 * any other reason must be written down, started again, and leave calls that can be
 * joined.
 *
 * The packet was measured against 3.24.2: 24 bytes, an RTP packet whose header
 * extension has length zero, aborted the worker (SIGABRT). There is one worker for
 * every call on the server.
 */

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})

const scope = (name: string): string => createHash("sha256").update(name).digest("base64url")
const kill = (pid: number): void => void process.kill(pid, "SIGKILL")

async function freePort(): Promise<number> {
  const socket = createSocket("udp4")
  await new Promise<void>((ready) => socket.bind(0, "127.0.0.1", ready))
  const { port } = socket.address()
  await new Promise<void>((ready) => socket.close(() => ready()))
  return port
}

describe("a hostile packet (N-1)", () => {
  it("does not stop the worker, whatever the length of the header extension", async () => {
    const worker = await mediasoup.createWorker({ logLevel: "none" })
    closing.push(async () => worker.close())
    const router = await worker.createRouter({ mediaCodecs: [{ kind: "audio", mimeType: "audio/opus", clockRate: 48000, channels: 2 }] })
    const transport = await router.createPlainTransport({ listenInfo: { protocol: "udp", ip: "127.0.0.1" }, comedia: true, rtcpMux: true })
    const producer = await transport.produce({
      kind: "audio",
      rtpParameters: {
        mid: "0",
        codecs: [{ mimeType: "audio/opus", payloadType: 111, clockRate: 48000, channels: 2 }],
        headerExtensions: [
          { uri: "urn:ietf:params:rtp-hdrext:sdes:mid", id: 1 },
          { uri: "urn:ietf:params:rtp-hdrext:ssrc-audio-level", id: 2 },
        ],
        encodings: [{ ssrc: 1234 }],
      },
    })
    const socket = createSocket("udp4")
    closing.push(async () => void socket.close())
    // Two-byte header extension (0x1000), id 2, with the length first right and then zero.
    for (const [sequence, length] of [[1, 1], [2, 0]] as const) {
      const packet = Buffer.from([0x90, 111, 0, sequence, 0, 0, 0, 1, 0, 0, 4, 210, 0x10, 0, 0, 1, 2, length, 0, 0, 1, 2, 3, 4])
      socket.send(packet, transport.tuple.localPort, "127.0.0.1")
    }
    const packets = async (): Promise<number> => (worker.closed ? -1 : ((await producer.getStats())[0]?.packetCount ?? 0))
    for (let i = 0; i < 40 && (await packets()) === 0; i++) await new Promise((r) => setTimeout(r, 25))
    await new Promise((r) => setTimeout(r, 200))
    expect(worker.closed).toBe(false)
    expect(await packets()).toBeGreaterThan(0)
  })
})

describe("a worker that dies (D-6)", () => {
  it("is written down and replaced, and a new entry works", async () => {
    const lines: string[] = []
    const engine = await MotorDeMedia.arrancar({ porto: 0, anunciarIp: "", escutarEm: "127.0.0.1", registar: (line) => lines.push(line), pausasDeRearranque: [20] })
    closing.push(() => engine.fechar())
    let returned = 0
    engine.quandoVoltar(() => returned++)
    await engine.entrar("call", "ana")
    const first = engine.pid
    kill(first)
    await ate(() => returned === 1, "a new worker", 5_000, 10)
    expect(engine.estaDePe()).toBe(true)
    expect(engine.pid).not.toBe(first)
    expect(engine.ambitosAbertos).toBe(0)
    expect(lines[0]).toMatch(/media worker died: .*SIGKILL.*Calls dropped: 1/)
    expect(lines[1]).toMatch(/media worker is up again/)

    await engine.entrar("call", "ana")
    await expect(engine.criarTransporte("call", "ana", "envio")).resolves.toBeDefined()

    // And again: the watch is on the new worker too.
    kill(engine.pid)
    await ate(() => returned === 2, "a third worker", 5_000, 10)
    expect(engine.estaDePe()).toBe(true)
  })

  it("keeps trying when the start itself fails", async () => {
    const lines: string[] = []
    const port = await freePort()
    const engine = await MotorDeMedia.arrancar({ porto: port, anunciarIp: "", escutarEm: "127.0.0.1", registar: (line) => lines.push(line), pausasDeRearranque: [200, 50] })
    closing.push(() => engine.fechar())
    kill(engine.pid)
    await ate(() => !engine.estaDePe(), "the death", 5_000, 5)
    // Something else takes the port before the new worker does.
    const thief = createSocket("udp4")
    await new Promise<void>((ready) => thief.bind(port, "127.0.0.1", ready))
    await ate(() => lines.some((line) => line.includes("did not start again")), "a failed attempt", 5_000, 10)
    expect(engine.estaDePe()).toBe(false)
    await new Promise<void>((ready) => thief.close(() => ready()))
    await ate(() => engine.estaDePe(), "the engine back", 5_000, 10)
  })

  it("starts later when the first start fails, and a server asks for that", async () => {
    const port = await freePort()
    const thief = createSocket("udp4")
    await new Promise<void>((ready) => thief.bind(port, "127.0.0.1", ready))
    const options = { porto: port, anunciarIp: "", escutarEm: "127.0.0.1", pausasDeRearranque: [50] }
    await expect(MotorDeMedia.arrancar(options)).rejects.toThrow()

    const lines: string[] = []
    const engine = await MotorDeMedia.arrancar({ ...options, insistir: true, registar: (line) => lines.push(line) })
    closing.push(() => engine.fechar())
    let returned = 0
    engine.quandoVoltar(() => returned++)
    expect(engine.estaDePe()).toBe(false)
    expect(engine.pid).toBe(0)
    // The deploy looks for these words.
    expect(lines[0]).toContain("o motor de media não arrancou")
    await expect(engine.entrar("call", "ana")).rejects.toThrow("o motor de media deste servidor não e")
    await new Promise<void>((ready) => thief.close(() => ready()))
    await ate(() => returned === 1, "the engine up", 5_000, 10)
    await engine.entrar("call", "ana")
    await expect(engine.criarTransporte("call", "ana", "envio")).resolves.toBeDefined()

    const wrong = { porto: port, anunciarIp: "", escutarEm: "0.0.0.0", insistir: true }
    await expect(MotorDeMedia.arrancar(wrong)).rejects.toThrow("ENCLAVE_SFU_ANNOUNCED_IP")
  })

  it("is not replaced after the engine closed", async () => {
    const lines: string[] = []
    const engine = await MotorDeMedia.arrancar({ porto: 0, anunciarIp: "", escutarEm: "127.0.0.1", registar: (line) => lines.push(line), pausasDeRearranque: [50] })
    kill(engine.pid)
    await ate(() => !engine.estaDePe(), "the death", 5_000, 5)
    await engine.fechar()
    await new Promise((r) => setTimeout(r, 300))
    expect(engine.estaDePe()).toBe(false)
    expect(lines).toHaveLength(1)
  })
})

describe("the clients of a worker that died (D-6)", () => {
  async function inCall(server: ServidorDeTeste): Promise<{ client: Cliente; join: (client: Cliente) => Promise<void>; identity: ReturnType<typeof generateIdentity> }> {
    const identity = generateIdentity(server.casa)
    const channel = moradaDeSala(server.casa)
    const client = await Cliente.ligar(server.url, identity)
    client.enviar({ t: "channel.subscribe", channels: [channel] })
    const join = async (who: Cliente): Promise<void> => {
      who.enviar({ t: "sfu.scope.join", channel, scope: scope("general") })
      await who.proximoDe("sfu.scope.joined")
    }
    await join(client)
    return { client, join, identity }
  }

  it("are disconnected once the engine is back, so that every app rebuilds its call", async () => {
    const server = await levantarServidor({ sfuPort: await freePort() })
    closing.push(() => server.fechar())
    const { client, join, identity } = await inCall(server)
    // A connection with no call is left alone.
    const quiet = await Cliente.ligar(server.url, generateIdentity(server.casa))

    let engineUpAtClose: boolean | null = null
    const closed = client.fechado().then(() => (engineUpAtClose = server.enclave.media!.estaDePe()))
    kill(server.enclave.media!.pid)
    await closed
    // Closed before the engine is back, the rebuild would be refused with `sem-sfu` and the call would end.
    expect(engineUpAtClose).toBe(true)

    const again = await Cliente.ligar(server.url, identity)
    await join(again)
    await quiet.ateAoPong()
    again.fechar()
    quiet.fechar()
  })
})
