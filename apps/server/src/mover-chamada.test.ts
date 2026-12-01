import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { Call } from "@enclave/client-core"
import type { Payload, UserAddress } from "@enclave/protocol"
import { Gateway } from "./gateway.js"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../testes/cliente-de-teste.js"

/**
 * Moving a person between voice rooms, end to end (A-102).
 *
 * `mover.test.ts` stops at the target's session event, with the target in no
 * call. Here both people are in a real `Call`, wired to the session as the
 * bridges wire it, and the test reads where the target's call ends up: its own
 * `moved` event and the `voice.join` the mover hears for the new room.
 *
 * Node has no WebRTC, so the peer connection and the microphone are faked, as in
 * `estado-de-voz.test.ts`. The server, the sessions, MLS and the call are real.
 */

class LigacaoFingida {
  localDescription: { type: string; sdp: string } | null = null
  remoteDescription: { type: string; sdp: string } | null = null
  connectionState = "new"
  onicecandidate: ((evento: unknown) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  ontrack: ((evento: unknown) => void) | null = null
  addTrack(): unknown {
    return {}
  }
  async createOffer(): Promise<{ type: string; sdp: string }> {
    return { type: "offer", sdp: "v=0\r\no=- fingida\r\n" }
  }
  async createAnswer(): Promise<{ type: string; sdp: string }> {
    return { type: "answer", sdp: "v=0\r\no=- fingida\r\n" }
  }
  async setLocalDescription(d: { type: string; sdp: string }): Promise<void> {
    this.localDescription = d
  }
  async setRemoteDescription(d: { type: string; sdp: string }): Promise<void> {
    this.remoteDescription = d
  }
  async addIceCandidate(): Promise<void> {}
  close(): void {}
}

function fingirWebRTC(): void {
  const faixa = { kind: "audio", enabled: true, stop: () => {} }
  vi.stubGlobal("RTCPeerConnection", LigacaoFingida)
  vi.stubGlobal("RTCRtpSender", class {})
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () =>
        ({
          getTracks: () => [faixa],
          getAudioTracks: () => [faixa],
          getVideoTracks: () => [],
        }) as unknown as MediaStream,
    },
  })
}

interface NaChamada {
  call: Call
  /** The rooms this call was moved to, in order. */
  movida: string[]
  /** Voice joins this device heard, by sender. */
  ouviu: { from: string; room: string }[]
}

/** The call engine wired to the session with the same lines the bridges use. */
function ligarChamada(conta: ContaDeTeste): NaChamada {
  const call = new Call({
    get selfAddress(): UserAddress {
      return conta.session.identity.address
    },
    sendSignal: (channel: string, payload: Payload) => conta.session.send(channel, payload).then(() => undefined),
    mediaKey: (channel: string, address: UserAddress) => conta.session.mediaKey(channel, address),
    reservarContadorSframe: (channel: string, keyId: number) => conta.session.reservarContadorSframe(channel, keyId),
  })
  const estado: NaChamada = { call, movida: [], ouviu: [] }
  conta.session.on("voice", (evento) => {
    if (evento.payload.t === "voice.join") estado.ouviu.push({ from: evento.from, room: evento.payload.room ?? "" })
    void call.handleSignal(evento.channel, evento.from, evento.payload).catch(() => {})
  })
  call.on("moved", (evento) => estado.movida.push(evento.room))
  return estado
}

/** Whether `quem` last heard `alvo` join `room`. */
const ouviuEm = (quem: NaChamada, alvo: string, room: string): boolean =>
  quem.ouviu.filter((sinal) => sinal.from === alvo).at(-1)?.room === room

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  fingirWebRTC()
  servidor = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  vi.unstubAllGlobals()
  await servidor?.fechar()
})

/** Ana founds the channel; Ana and Carla (and Bruno, if asked) are in it, and Ana and Carla are in the call in room "a". */
async function naSalaA(comBruno = false): Promise<{ canal: string; ana: ContaDeTeste; carla: ContaDeTeste; bruno: ContaDeTeste | null; daAna: NaChamada; daCarla: NaChamada }> {
  const nomes = comBruno ? ["Ana", "Carla", "Bruno"] : ["Ana", "Carla"]
  const contas = await contasDeTeste(servidor, nomes)
  abertas.push(...contas)
  const [ana, carla, bruno] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste | undefined]
  const canal = await canalComTodos(servidor, ana, bruno ? [carla, bruno] : [carla])
  const daAna = ligarChamada(ana)
  const daCarla = ligarChamada(carla)
  await daAna.call.join(canal, { room: "a" })
  await daCarla.call.join(canal, { room: "a" })
  await ate(() => ouviuEm(daAna, carla.address, "a"), "Ana hears Carla in room a")
  return { canal, ana, carla, bruno: bruno ?? null, daAna, daCarla }
}

const texto = (body: string): Payload =>
  ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], mentions: [], links: [] }) as Payload

describe("moving a person in a call, end to end (A-102)", () => {
  it("both idle: Carla's call goes to room b, and Ana hears her there", async () => {
    const { canal, ana, carla, daAna, daCarla } = await naSalaA()
    await ana.session.moveVoice(canal, carla.address, "b", "a")
    await ate(() => daCarla.movida.includes("b"), "Carla's call moves to room b", 10_000)
    await ate(() => ouviuEm(daAna, carla.address, "b"), "Ana hears Carla in room b", 10_000)
    expect(daCarla.call.channel).toBe(canal)
  }, 120_000)

  it("Carla's channel is catching up when the move arrives: her call still goes to room b", async () => {
    const { canal, ana, carla, bruno, daCarla } = await naSalaA(true)
    // Carla's socket drops while Bruno writes 300 lines, so her reconnect has pages to read.
    carla.session.disconnect()
    for (let lote = 0; lote < 12; lote++) {
      await bruno!.session.sendBatch(canal, Array.from({ length: 25 }, (_, i) => texto(`away ${lote * 25 + i + 1}`)))
    }
    let enviada: Promise<void> | undefined
    let durante = false
    carla.session.on("message", (m) => {
      if (m.channel !== canal || enviada !== undefined) return
      durante = carla.session.aRecuperar(canal)
      enviada = ana.session.moveVoice(canal, carla.address, "b", "a")
    })
    void carla.session.connect()
    await ate(() => enviada !== undefined, "Ana moves Carla during the catch-up", 60_000)
    await enviada
    expect(durante).toBe(true)
    await ate(() => daCarla.movida.includes("b"), "Carla's call moves to room b", 30_000)
  }, 180_000)

  it("Ana's account is at the server's send cap: the move goes when there is room, and resolves only then", async () => {
    const { canal, ana, carla, daAna, daCarla } = await naSalaA()
    const alvo = Gateway as unknown as Record<string, number>
    const tecto = alvo["ENVIOS_POR_MINUTO"] as number
    const janela = alvo["JANELA_DOS_TECTOS_MS"] as number
    // An 8 s window: the server's wait is longer than the 5 s a voice signal stays fresh.
    alvo["JANELA_DOS_TECTOS_MS"] = 8_000
    alvo["ENVIOS_POR_MINUTO"] = 10
    try {
      // Ana fills her budget with ten lines at once.
      await ana.session.sendBatch(canal, Array.from({ length: 10 }, (_, i) => texto(`busy ${i}`)))
      const desde = Date.now()
      await ana.session.moveVoice(canal, carla.address, "b", "a")
      // Resolved on the echo, after the server made room, and not on the refused write.
      expect(Date.now() - desde).toBeGreaterThan(1_000)
      await ate(() => daCarla.movida.includes("b"), "Carla's call moves to room b", 15_000)
      await ate(() => ouviuEm(daAna, carla.address, "b"), "Ana hears Carla in room b", 15_000)
    } finally {
      alvo["ENVIOS_POR_MINUTO"] = tecto
      alvo["JANELA_DOS_TECTOS_MS"] = janela
    }
  }, 120_000)

  it("a move whose origin room is stale is refused by Carla's call, and she stays where she is", async () => {
    const { canal, ana, carla, daAna, daCarla } = await naSalaA()
    // Carla went to room c on her own; Ana still sees her in a.
    await daCarla.call.join(canal, { room: "c" })
    await ate(() => ouviuEm(daAna, carla.address, "c"), "Ana hears Carla in room c")
    await ana.session.moveVoice(canal, carla.address, "b", "a")
    // A marker after the stale move: once Carla obeys it, the stale one was already read.
    await ana.session.moveVoice(canal, carla.address, "d", "c")
    await ate(() => daCarla.movida.includes("d"), "Carla's call obeys the current move", 10_000)
    expect(daCarla.movida).toEqual(["d"])
  }, 120_000)
})
