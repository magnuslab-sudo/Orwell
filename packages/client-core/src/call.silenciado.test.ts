import { Payload, type UserAddress } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Call, type CallBridge, type MediaKeyMaterial } from "./call.js"
import { ERRO_SILENCIADO } from "./sessao/moderacao.js"

/**
 * A timed-out member in voice (1.4.11, owner). They may be in a voice room, but their
 * microphone, camera and screen stay off until the timeout ends:
 *  - their own app refuses to turn them on, and turns them off when the timeout arrives;
 *  - every receiver that holds the timeout disables the media that comes from them (an old
 *    app that still sends it is not heard and not seen), until the timeout ends.
 * The timeout is the community's (`role.assign.mute`, `sessao/moderacao.ts`): the call reads
 * it through `caladoAte` in the bridge.
 */
// -------------------------------------------------------------------- stubs

class FakePeerConnection {
  static instances: FakePeerConnection[] = []
  localDescription: { type: string; sdp: string } | null = null
  connectionState = "new"
  closed = false
  ontrack: ((event: unknown) => void) | null = null
  onicecandidate: ((event: unknown) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  constructor() {
    FakePeerConnection.instances.push(this)
  }
  addTrack(): unknown {
    return {}
  }
  addTransceiver(): unknown {
    return { sender: {} }
  }
  async createOffer(): Promise<{ type: string; sdp: string }> {
    return { type: "offer", sdp: "v=0\r\n" }
  }
  async createAnswer(): Promise<{ type: string; sdp: string }> {
    return { type: "answer", sdp: "v=0\r\n" }
  }
  async setLocalDescription(d: { type: string; sdp: string }): Promise<void> {
    this.localDescription = d
  }
  async setRemoteDescription(): Promise<void> {}
  async addIceCandidate(): Promise<void> {}
  close(): void {
    this.closed = true
  }
  /** A camera and microphone arriving from the other side. */
  emitirPessoa(fluxo: MediaStream): void {
    this.ontrack?.({ track: fluxo.getTracks()[0], streams: [fluxo], receiver: {}, transceiver: undefined })
  }
  emitConnected(): void {
    this.connectionState = "connected"
    this.onconnectionstatechange?.()
  }
}


function faixa(kind: "audio" | "video"): MediaStreamTrack {
  return { kind, enabled: true, stop: vi.fn(), onended: null } as unknown as MediaStreamTrack
}

function fakeStream(...faixas: MediaStreamTrack[]): MediaStream {
  const todas = faixas.length > 0 ? faixas : [faixa("audio")]
  return {
    id: `fluxo-${Math.random()}`,
    getTracks: () => todas,
    getAudioTracks: () => todas.filter((t) => t.kind === "audio"),
    getVideoTracks: () => todas.filter((t) => t.kind === "video"),
    getTrackById: () => null,
    addTrack: () => {},
  } as unknown as MediaStream
}

const ALICE = "@alice-um-dois-tres:s" as UserAddress
const BRUNO = "@bruno-um-dois-tres:s" as UserAddress
const CANAL = "!geral:s"
const SALA = "contio-geral"

/** Until when each person is timed out here; absent: not timed out. */
let silencios = new Map<string, number>()

type Ponte = CallBridge & { sent: { channel: string; payload: Payload }[] }

function ponte(selfAddress: UserAddress): Ponte {
  const sent: { channel: string; payload: Payload }[] = []
  return {
    selfAddress,
    sent,
    async sendSignal(channel, payload) {
      sent.push({ channel, payload })
    },
    async mediaKey(): Promise<MediaKeyMaterial | null> {
      return { keyId: 1, senderId: 0, material: new Uint8Array(28) }
    },
    async reservarContadorSframe(): Promise<number> {
      return 0
    },
    sfu: { suportaSfu: () => false } as unknown as CallBridge["sfu"],
    caladoAte: (_canal: string, address: UserAddress) => {
      const ate = silencios.get(address)
      return ate !== undefined && ate > Date.now() ? ate : null
    },
  }
}

const joins = (p: Ponte): Extract<Payload, { t: "voice.join" }>[] =>
  p.sent.map((cada) => cada.payload).filter((payload): payload is Extract<Payload, { t: "voice.join" }> => payload.t === "voice.join")

const joinDe = (room: string, joinId = "aaaaaaaaaaaaaaaaaaaaaaaa"): Payload =>
  ({ t: "voice.join", at: Date.now(), video: true, sframe: false, alone: false, muted: false, room, joinId }) as Payload

let getUserMedia: ReturnType<typeof vi.fn>
let getDisplayMedia: ReturnType<typeof vi.fn>
let local: MediaStream

beforeEach(() => {
  silencios = new Map()
  FakePeerConnection.instances = []
  local = fakeStream(faixa("audio"), faixa("video"))
  getUserMedia = vi.fn(async () => local)
  getDisplayMedia = vi.fn(async () => fakeStream(faixa("video")))
  vi.stubGlobal("RTCPeerConnection", FakePeerConnection)
  vi.stubGlobal("RTCRtpSender", class {})
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getDisplayMedia } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("outside a call, before the account is open", () => {
  it("setMuted and setCameraOff never ask who we are (the app mutes before the login)", () => {
    const p = ponte(ALICE)
    Object.defineProperty(p, "selfAddress", {
      get() {
        throw new Error("no identity loaded")
      },
    })
    const call = new Call(p)
    expect(() => call.setMuted(false)).not.toThrow()
    expect(() => call.setCameraOff(false)).not.toThrow()
    expect(call.caladoAte).toBeNull()
  })
})

describe("a timed-out member's own app", () => {
  it("joins with the microphone and the camera off, and says so", async () => {
    silencios.set(ALICE, Date.now() + 600_000)
    const p = ponte(ALICE)
    const call = new Call(p)
    await call.join(CANAL, { room: SALA, video: true })
    expect(local.getAudioTracks().every((t) => !t.enabled)).toBe(true)
    expect(local.getVideoTracks().every((t) => !t.enabled)).toBe(true)
    expect(joins(p).at(-1)).toMatchObject({ muted: true })
  })

  it("refuses to turn on the microphone, the camera or the screen, with the timeout sentence", async () => {
    silencios.set(ALICE, Date.now() + 600_000)
    const p = ponte(ALICE)
    const call = new Call(p)
    const erros: string[] = []
    call.on("error", ({ detail }) => erros.push(detail))
    await call.join(CANAL, { room: SALA, video: true })
    call.setMuted(false)
    call.setCameraOff(false)
    expect(local.getAudioTracks().every((t) => !t.enabled)).toBe(true)
    expect(local.getVideoTracks().every((t) => !t.enabled)).toBe(true)
    expect(await call.startScreenShare()).toBe(false)
    expect(getDisplayMedia).not.toHaveBeenCalled()
    expect(erros.filter((e) => e === ERRO_SILENCIADO).length).toBeGreaterThanOrEqual(3)
    expect(call.caladoAte).toBe(silencios.get(ALICE))
  })

  it("a timeout that arrives during the call turns the microphone and the camera off", async () => {
    const p = ponte(ALICE)
    const call = new Call(p)
    await call.join(CANAL, { room: SALA, video: true })
    expect(local.getAudioTracks().every((t) => t.enabled)).toBe(true)
    silencios.set(ALICE, Date.now() + 600_000)
    call.reverSilencios()
    expect(local.getAudioTracks().every((t) => !t.enabled)).toBe(true)
    expect(local.getVideoTracks().every((t) => !t.enabled)).toBe(true)
    await vi.waitFor(() => expect(joins(p).at(-1)).toMatchObject({ muted: true }))
  })

  it("when the timeout ends, the person may turn the microphone on again", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
    silencios.set(ALICE, Date.now() + 60_000)
    const p = ponte(ALICE)
    const call = new Call(p)
    await call.join(CANAL, { room: SALA })
    await vi.advanceTimersByTimeAsync(61_000)
    expect(call.caladoAte).toBeNull()
    call.setMuted(false)
    expect(local.getAudioTracks().every((t) => t.enabled)).toBe(true)
  })
})

describe("every receiver that holds the timeout", () => {
  async function comOBruno(): Promise<{ call: Call; listas: { micMuted: boolean; video: boolean; screen: MediaStream | null; stream: MediaStream | null }[]; fluxo: MediaStream }> {
    const p = ponte(ALICE)
    const call = new Call(p)
    const listas: { micMuted: boolean; video: boolean; screen: MediaStream | null; stream: MediaStream | null }[] = []
    call.on("participants", ({ participants }) => {
      const bruno = participants.find((q) => q.address === BRUNO)
      if (bruno) listas.push(bruno)
    })
    await call.join(CANAL, { room: SALA })
    await call.handleSignal(CANAL, BRUNO, joinDe(SALA))
    if (FakePeerConnection.instances.length === 0) {
      await call.handleSignal(CANAL, BRUNO, { t: "voice.offer", to: ALICE, sdp: "v=0\r\n", room: SALA } as unknown as Payload)
    }
    const fluxo = fakeStream(faixa("audio"), faixa("video"))
    FakePeerConnection.instances.at(-1)!.emitirPessoa(fluxo)
    return { call, listas, fluxo }
  }

  it("disables the voice and the face that come from a timed-out member (an old app may still send them)", async () => {
    silencios.set(BRUNO, Date.now() + 600_000)
    const { listas, fluxo } = await comOBruno()
    expect(fluxo.getTracks().every((t) => !t.enabled)).toBe(true)
    expect(listas.at(-1)).toMatchObject({ micMuted: true, video: false, screen: null })
  })

  it("a timeout that arrives during the call disables them; when it ends they come back", async () => {
    const { call, listas, fluxo } = await comOBruno()
    expect(fluxo.getTracks().every((t) => t.enabled)).toBe(true)
    silencios.set(BRUNO, Date.now() + 600_000)
    call.reverSilencios()
    expect(fluxo.getTracks().every((t) => !t.enabled)).toBe(true)
    expect(listas.at(-1)).toMatchObject({ micMuted: true, video: false })
    silencios.delete(BRUNO)
    call.reverSilencios()
    expect(fluxo.getTracks().every((t) => t.enabled)).toBe(true)
  })

  it("someone else's media is never touched", async () => {
    silencios.set("@carla-um-dois-tres:s", Date.now() + 600_000)
    const { fluxo } = await comOBruno()
    expect(fluxo.getTracks().every((t) => t.enabled)).toBe(true)
  })
})
