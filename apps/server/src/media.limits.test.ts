import { generateIdentity, moradaDeSala } from "@enclave/protocol"
import { createHash } from "node:crypto"
import { createSocket } from "node:dgram"
import type { types } from "mediasoup"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { Cliente, levantarServidor } from "../testes/cliente-de-teste.js"
import { MotorDeMedia, RecusaDeMedia } from "./media.js"

/** J-2: one account cannot take the video budget of the server. J-8: a request that crosses another, or a leave, passes no cap and leaves nothing behind. */

let engine: MotorDeMedia
let call = ""
let calls = 0

beforeAll(async () => {
  engine = await MotorDeMedia.arrancar({ porto: 0, anunciarIp: "", escutarEm: "127.0.0.1", intervaloDaChaveDoEcra: 0, registar: () => {} })
})
afterAll(() => engine.fechar())
afterEach(async () => {
  for (const who of ["ana", "bea", "cris", "dina", "eva"]) await engine.sair(who)
})

const video = (ssrc: number): types.RtpParameters => ({
  codecs: [{ mimeType: "video/VP8", payloadType: 101, clockRate: 90000, parameters: {}, rtcpFeedback: [] }],
  headerExtensions: [],
  encodings: [{ ssrc, maxBitrate: 1_000_000 }],
  rtcp: { cname: "t" },
})
const outcome = (request: Promise<unknown>): Promise<string> =>
  request.then(
    () => "ok",
    (error: unknown) => (error instanceof RecusaDeMedia ? error.codigo : String(error)),
  )
const videoOut = (): number => engine.saida().video.uso
const newCall = (): string => (call = `call-${++calls}`)
const sender = async (who: string): Promise<string> => {
  await engine.entrar(call, who)
  return (await engine.criarTransporte(call, who, "envio")).id
}
const listener = async (who: string): Promise<{ transport: string; caps: types.RtpCapabilities }> => {
  const { rtpCapabilities } = await engine.entrar(call, who)
  return { transport: (await engine.criarTransporte(call, who, "recepcao")).id, caps: rtpCapabilities }
}

describe("the video budget of the server (J-2)", () => {
  it("does not serve a person their own screen", async () => {
    newCall()
    const { id } = await engine.produzir("ana", await sender("ana"), "video", video(1), "ecra")
    const own = await listener("ana")
    expect(await outcome(engine.consumir("ana", own.transport, id, own.caps))).toBe("produtor-proprio")
    expect(videoOut()).toBe(0)
  })

  it("counts one viewer once, however many times they ask", async () => {
    newCall()
    const { id } = await engine.produzir("ana", await sender("ana"), "video", video(1), "ecra")
    const bea = await listener("bea")
    const first = await engine.consumir("bea", bea.transport, id, bea.caps)
    const cost = videoOut()
    expect(cost).toBeGreaterThan(0)
    let last = first
    for (let i = 0; i < 40; i++) last = await engine.consumir("bea", bea.transport, id, bea.caps)
    expect(videoOut()).toBe(cost)
    // The newest one is the one that works: it is the one the app asked for last.
    await expect(engine.retomar("bea", bea.transport, last.id)).resolves.toBeUndefined()
    expect(await outcome(engine.retomar("bea", bea.transport, first.id))).toBe("consumidor-desconhecido")
    // Another person still gets the same screen.
    const cris = await listener("cris")
    expect(await outcome(engine.consumir("cris", cris.transport, id, cris.caps))).toBe("ok")
    expect(videoOut()).toBe(2 * cost)
  })

  it("answers only one of two equal requests that cross", async () => {
    newCall()
    const { id } = await engine.produzir("ana", await sender("ana"), "video", video(1), "camara")
    const bea = await listener("bea")
    const both = await Promise.all([1, 2].map(() => outcome(engine.consumir("bea", bea.transport, id, bea.caps))))
    expect(both.sort()).toEqual(["consumo-repetido", "ok"])
  })
})

describe("requests that cross (J-8)", () => {
  it("lets in no more screens than the cap", async () => {
    newCall()
    const people = ["ana", "bea", "cris", "dina"]
    const transports: string[] = []
    for (const who of people) transports.push(await sender(who))
    const all = await Promise.all(people.map((who, i) => outcome(engine.produzir(who, transports[i]!, "video", video(10 + i), "ecra"))))
    expect(all).toEqual(["ok", "ok", "ecra-ocupado", "ecra-ocupado"])
  })

  it("lets one person send one camera, asked twice at once", async () => {
    newCall()
    const transport = await sender("ana")
    const both = await Promise.all([1, 2].map((n) => outcome(engine.produzir("ana", transport, "video", video(n), "camara"))))
    expect(both).toEqual(["ok", "fonte-repetida"])
  })

  it("keeps no flow of somebody who left while it started", async () => {
    newCall()
    const transport = await sender("ana")
    await engine.entrar(call, "bea")
    const starting = outcome(engine.produzir("ana", transport, "video", video(1), "ecra"))
    await engine.sair("ana")
    expect(await starting).not.toBe("ok")
    expect((await engine.entrar(call, "cris")).produtores).toEqual([])
    // The slot of the screen is free again.
    expect(await outcome(engine.produzir("bea", (await engine.criarTransporte(call, "bea", "envio")).id, "video", video(2), "ecra"))).toBe("ok")
  })

  it("gives back the bandwidth of a viewer who left while the flow started", async () => {
    newCall()
    const { id } = await engine.produzir("ana", await sender("ana"), "video", video(1), "ecra")
    const bea = await listener("bea")
    const starting = outcome(engine.consumir("bea", bea.transport, id, bea.caps))
    await engine.sair("bea")
    expect(await starting).not.toBe("ok")
    expect(videoOut()).toBe(0)
  })

  it("obeys a leave that comes before the join is answered", async () => {
    const socket = createSocket("udp4")
    await new Promise<void>((ready) => socket.bind(0, "127.0.0.1", ready))
    const port = socket.address().port
    await new Promise<void>((ready) => socket.close(() => ready()))
    const server = await levantarServidor({ sfuPort: port })
    try {
      const channel = moradaDeSala(server.casa)
      const scope = createHash("sha256").update("general").digest("base64url")
      const client = await Cliente.ligar(server.url, generateIdentity(server.casa))
      client.enviar({ t: "channel.subscribe", channels: [channel] })
      await client.ateAoPong()
      client.enviar({ t: "sfu.scope.join", channel, scope, ref: "first" })
      client.enviar({ t: "sfu.scope.leave", channel, scope })
      expect(await client.proximoDe("sfu.error")).toMatchObject({ code: "fora-da-chamada", ref: "first" })
      await client.ateAoPong()
      expect(server.enclave.media!.ambitosAbertos).toBe(0)
      // Leave and join again at once: the person stays.
      client.enviar({ t: "sfu.scope.join", channel, scope, ref: "second" })
      client.enviar({ t: "sfu.scope.leave", channel, scope })
      client.enviar({ t: "sfu.scope.join", channel, scope, ref: "third" })
      expect(await client.proximoDe("sfu.scope.joined")).toMatchObject({ ref: "third" })
      client.enviar({ t: "sfu.transport.create", channel, scope, direction: "envio" })
      await client.proximoDe("sfu.transport.created")
      client.fechar()
    } finally {
      await server.fechar()
    }
  })
})
