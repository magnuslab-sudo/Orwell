import type { Payload, UserAddress } from "@enclave/protocol"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Call, type CallBridge, type MediaKeyMaterial } from "./call.js"

/**
 * P-12 (1.3.43): offers, answers and ICE candidates by the ephemeral signal.
 *
 * A mesh call stored every offer, answer and candidate in the channel, and every
 * member caught them up later. Now a client says `sinais` in its `voice.join`,
 * and what is addressed to it goes by the live-only path. A peer that does not
 * say it (an older client, whose live-only path takes `voice.join` beats only)
 * gets them stored, as before. When the live-only path refuses, the payload is
 * stored.
 */

class FakePeerConnection {
  localDescription: { type: string; sdp: string } | null = null
  remoteDescription: { type: string; sdp: string } | null = null
  connectionState = "new"
  ontrack: ((event: unknown) => void) | null = null
  onicecandidate: ((event: unknown) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  addTransceiver(kind: string): { kind: string; sender: { track: null; replaceTrack: () => Promise<void> }; mid: null } {
    return { kind, sender: { track: null, replaceTrack: async () => {} }, mid: null }
  }
  addTrack(): { track: null; replaceTrack: () => Promise<void> } {
    return { track: null, replaceTrack: async () => {} }
  }
  getTransceivers(): unknown[] {
    return []
  }
  getSenders(): unknown[] {
    return []
  }
  async createOffer(): Promise<{ type: string; sdp: string }> {
    return { type: "offer", sdp: "v=0\r\n" }
  }
  async createAnswer(): Promise<{ type: string; sdp: string }> {
    return { type: "answer", sdp: "v=0\r\n" }
  }
  async setLocalDescription(d: { type: string; sdp: string }): Promise<void> {
    this.localDescription = d
    // A candidate right away, as a real connection gathers one.
    queueMicrotask(() => this.onicecandidate?.({ candidate: { candidate: "candidate:1 1 udp 1 127.0.0.1 9 typ host", sdpMid: "0", sdpMLineIndex: 0 } }))
  }
  async setRemoteDescription(d: { type: string; sdp: string }): Promise<void> {
    this.remoteDescription = d
  }
  async addIceCandidate(): Promise<void> {}
  close(): void {}
}

const ALICE = "@alice:enclave.test" as UserAddress
const BRUNO = "@bruno:enclave.test" as UserAddress
const CHANNEL = "!geral:enclave.test"

type Ponte = CallBridge & { guardados: Payload[]; efemeros: Payload[] }

function ponte(selfAddress: UserAddress, entregar: (payload: Payload) => Promise<void>, efemero: "sim" | "nao" | "recusa"): Ponte {
  const guardados: Payload[] = []
  const efemeros: Payload[] = []
  return {
    selfAddress,
    guardados,
    efemeros,
    async sendSignal(_channel, payload) {
      guardados.push(payload)
      await entregar(payload)
    },
    ...(efemero === "nao"
      ? {}
      : {
          async sendEphemeralSignal(_channel: string, payload: Payload): Promise<boolean> {
            if (efemero === "recusa" && payload.t !== "voice.join") return false
            efemeros.push(payload)
            await entregar(payload)
            return true
          },
        }),
    async mediaKey(): Promise<MediaKeyMaterial | null> {
      return { keyId: 1, senderId: 0, material: new Uint8Array(28) }
    },
    async reservarContadorSframe(): Promise<number> {
      return 0
    },
  }
}

beforeEach(() => {
  vi.stubGlobal("RTCPeerConnection", FakePeerConnection)
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: async () => ({ id: "m", getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [] }) },
  })
})

async function dois(alice: "sim" | "nao" | "recusa", bruno: "sim" | "nao" | "recusa"): Promise<{ daAlice: Ponte; doBruno: Ponte }> {
  let callBruno: Call
  const daAlice = ponte(ALICE, (p) => callBruno.handleSignal(CHANNEL, ALICE, p), alice)
  const callAlice = new Call(daAlice)
  const doBruno = ponte(BRUNO, (p) => callAlice.handleSignal(CHANNEL, BRUNO, p), bruno)
  callBruno = new Call(doBruno)
  await callAlice.join(CHANNEL)
  await callBruno.join(CHANNEL)
  await new Promise((r) => setTimeout(r, 50))
  return { daAlice, doBruno }
}

const negociacao = (p: Payload): boolean => p.t === "voice.offer" || p.t === "voice.answer" || p.t === "voice.ice"

describe("offers, answers and ICE by the ephemeral signal (P-12)", () => {
  it("two new clients: the negotiation never goes stored", async () => {
    const { daAlice, doBruno } = await dois("sim", "sim")
    const todos = [...daAlice.guardados, ...doBruno.guardados, ...daAlice.efemeros, ...doBruno.efemeros]
    expect(todos.some(negociacao)).toBe(true)
    expect([...daAlice.guardados, ...doBruno.guardados].filter(negociacao)).toEqual([])
    // The announcement says it.
    expect(daAlice.guardados.find((p) => p.t === "voice.join")).toMatchObject({ sinais: true })
  })

  it("a peer that does not say `sinais` (an older client) gets the negotiation stored", async () => {
    const { daAlice, doBruno } = await dois("sim", "nao")
    // Bruno has no live-only path: he never says `sinais`, so Alice stores what goes to him.
    expect(doBruno.guardados.find((p) => p.t === "voice.join")).not.toHaveProperty("sinais")
    expect(daAlice.efemeros.filter(negociacao)).toEqual([])
    expect([...daAlice.guardados, ...doBruno.guardados].some(negociacao)).toBe(true)
  })

  it("when the live-only path refuses, the payload is stored", async () => {
    const { daAlice, doBruno } = await dois("recusa", "recusa")
    expect([...daAlice.efemeros, ...doBruno.efemeros].filter(negociacao)).toEqual([])
    expect([...daAlice.guardados, ...doBruno.guardados].some(negociacao)).toBe(true)
  })
})
