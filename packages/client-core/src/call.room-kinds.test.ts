import type { Payload, UserAddress } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Call, type CallBridge, type MediaKeyMaterial } from "./call.js"
import { ERRO_CHAMADA_NA_SALA_DE_TEXTO } from "./roomKindRule.js"

/**
 * The call engine refuses to join a text room (1.4.0, decision 3): nothing
 * leaves, the microphone stays closed. The room kinds belong to the session;
 * the engine asks the bridge (`roomTakesCalls`). A host without the question
 * joins as before, and the session refuses the signalling anyway.
 */

class FakePeerConnection {
  localDescription: { type: string; sdp: string } | null = null
  connectionState = "new"
  ontrack: ((event: unknown) => void) | null = null
  onicecandidate: ((event: unknown) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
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
  close(): void {}
}

function fakeStream(): MediaStream {
  const audio = { kind: "audio", enabled: true, stop: vi.fn() }
  return { getTracks: () => [audio], getAudioTracks: () => [audio], getVideoTracks: () => [] } as unknown as MediaStream
}

const ALICE = "@alice-um-dois-tres:s" as UserAddress
const CANAL = "!geral:s"

function ponte(roomTakesCalls?: (channel: string, room: string) => boolean): CallBridge & { sent: Payload[] } {
  const sent: Payload[] = []
  return {
    selfAddress: ALICE,
    sent,
    async sendSignal(_channel, payload) {
      sent.push(payload)
    },
    async mediaKey(): Promise<MediaKeyMaterial | null> {
      return { keyId: 1, senderId: 0, material: new Uint8Array(28) }
    },
    async reservarContadorSframe(): Promise<number> {
      return 0
    },
    sfu: { suportaSfu: () => false } as unknown as CallBridge["sfu"],
    ...(roomTakesCalls ? { roomTakesCalls } : {}),
  }
}

let getUserMedia: ReturnType<typeof vi.fn>

beforeEach(() => {
  getUserMedia = vi.fn(async () => fakeStream())
  vi.stubGlobal("RTCPeerConnection", FakePeerConnection)
  vi.stubGlobal("RTCRtpSender", class {})
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getDisplayMedia: vi.fn() } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a chamada não entra numa sala de texto", () => {
  it("recusa com o erro que a interface mostra, sem abrir o microfone nem anunciar nada", async () => {
    const p = ponte((_canal, sala) => sala === "voz")
    const call = new Call(p)
    await expect(call.join(CANAL, { room: "texto" })).rejects.toThrow(ERRO_CHAMADA_NA_SALA_DE_TEXTO)
    await expect(call.join(CANAL)).rejects.toThrow(ERRO_CHAMADA_NA_SALA_DE_TEXTO)
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(p.sent).toEqual([])
  })

  it("entra numa sala de voz como sempre", async () => {
    const p = ponte((_canal, sala) => sala === "voz")
    const call = new Call(p)
    await call.join(CANAL, { room: "voz" })
    expect(p.sent.some((payload) => payload.t === "voice.join" && payload.room === "voz")).toBe(true)
  })

  it("um anfitrião sem a pergunta entra como antes", async () => {
    const p = ponte()
    const call = new Call(p)
    await call.join(CANAL, { room: "texto" })
    expect(p.sent.some((payload) => payload.t === "voice.join")).toBe(true)
  })
})
