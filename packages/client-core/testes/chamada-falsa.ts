import type { Payload, UserAddress } from "@enclave/protocol"
import { vi } from "vitest"
import type { CallBridge, MediaKeyMaterial } from "../src/call.js"
import type {
  ConsumidorDeMedia,
  DispositivoDeMedia,
  ParametrosDoTransporte,
  ProdutorDeMedia,
  TransporteDeMedia,
} from "../src/call-sfu.js"

/**
 * A `Call` with a pretend browser and a pretend server, for tests of the call by
 * the SFU. `montarBrowser` in each `beforeEach`, then `new Call(ponte(ALICE))`.
 */

export const pausa = (ms = 5): Promise<void> => new Promise((resolver) => setTimeout(resolver, ms))

/** A track that remembers whether it was stopped. */
export function faixa(kind: "audio" | "video"): MediaStreamTrack {
  const nova = {
    kind,
    enabled: true,
    readyState: "live",
    addEventListener: () => {},
    removeEventListener: () => {},
    getSettings: () => ({}),
    applyConstraints: async () => {},
    stop: vi.fn(() => {
      nova.readyState = "ended"
    }),
  }
  return nova as unknown as MediaStreamTrack
}

export class FakePeerConnection {
  static instances: FakePeerConnection[] = []
  localDescription: { type: string; sdp: string } | null = null
  connectionState = "new"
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
  close(): void {}
}

export function fakeStream(): MediaStream {
  const audio = faixa("audio")
  return {
    getTracks: () => [audio],
    getAudioTracks: () => [audio],
    getVideoTracks: () => [],
  } as unknown as MediaStream
}

export const ALICE = "@alice:s" as UserAddress
export const BRUNO = "@bruno:s" as UserAddress
export const CARLA = "@carla:s" as UserAddress
export const CANAL = "!geral:s"

/** The `mediasoup-client` pretending. Only what is needed to set up the call. */
export class DispositivoFalso implements DispositivoDeMedia {
  readonly rtpCapabilities = { codecs: [] }
  async load(): Promise<void> {}
  canProduce(): boolean {
    return true
  }
  #transporte(id: string): TransporteDeMedia {
    let aoLigar: ((d: { dtlsParameters: unknown }, feito: () => void, falhou: (e: Error) => void) => void) | null = null
    let aoProduzir:
      | ((
          d: { kind: "audio" | "video"; rtpParameters: unknown; appData: Record<string, unknown> },
          feito: (r: { id: string }) => void,
          falhou: (e: Error) => void,
        ) => void)
      | null = null

    const fecharDtls = async (): Promise<void> => {
      const ligar = aoLigar
      aoLigar = null
      if (ligar) await new Promise<void>((resolve, reject) => ligar({ dtlsParameters: {} }, resolve, reject))
    }

    return {
      id,
      on: (evento: "connect" | "produce", ouvinte: never) => {
        if (evento === "connect") aoLigar = ouvinte
        else aoProduzir = ouvinte
      },
      produce: async (opcoes): Promise<ProdutorDeMedia> => {
        // Like `mediasoup-client`: the sender is born before the offer and goes to `onRtpSender` (SEC-02).
        const emissor = {
          createEncodedStreams: () => ({ readable: new ReadableStream(), writable: new WritableStream() }),
        } as unknown as RTCRtpSender
        opcoes.onRtpSender?.(emissor)
        await fecharDtls()
        const feito = await new Promise<{ id: string }>((resolve, reject) =>
          aoProduzir?.(
            { kind: opcoes.track.kind as "audio" | "video", rtpParameters: {}, appData: opcoes.appData ?? {} },
            resolve,
            reject,
          ),
        )
        return { id: feito.id, rtpSender: emissor, close: () => {} }
      },
      consume: async (opcoes): Promise<ConsumidorDeMedia> => {
        await fecharDtls()
        return {
          id: opcoes.id,
          producerId: opcoes.producerId,
          track: { kind: "audio" } as MediaStreamTrack,
          rtpReceiver: {
            createEncodedStreams: () => ({ readable: new ReadableStream(), writable: new WritableStream() }),
          } as unknown as RTCRtpReceiver,
          close: () => {},
        }
      },
      close: () => {},
    }
  }
  createSendTransport(o: ParametrosDoTransporte): TransporteDeMedia {
    return this.#transporte(o.id)
  }
  createRecvTransport(o: ParametrosDoTransporte): TransporteDeMedia {
    return this.#transporte(o.id)
  }
}

export interface Ponte extends CallBridge {
  sent: Payload[]
  pedidosSfu: string[]
}

/** A bridge with SFU, which is the only path where the roster exists. */
export function ponte(selfAddress: UserAddress): Ponte {
  const sent: Payload[] = []
  const pedidosSfu: string[] = []
  return {
    selfAddress,
    sent,
    pedidosSfu,
    async sendSignal(_canal, payload) {
      sent.push(payload)
    },
    async mediaKey(): Promise<MediaKeyMaterial | null> {
      return { keyId: 41, senderId: 0, material: new Uint8Array(32).fill(7) }
    },
    async reservarContadorSframe(): Promise<number> {
      return 0
    },
    sfu: {
      suportaSfu: () => true,
      criarDispositivo: () => new DispositivoFalso(),
      async sfuEntrarNoAmbito(canal, ambito) {
        pedidosSfu.push(`scope.join:${canal}:${ambito}`)
        return { rtpCapabilities: {}, producers: [] }
      },
      sfuSairDoAmbito(canal, ambito) {
        pedidosSfu.push(`scope.leave:${canal}:${ambito}`)
      },
      async sfuCriarTransporte(_c, _a, sentido) {
        pedidosSfu.push(`transport.create:${sentido}`)
        return { id: `t-${sentido}`, iceParameters: {}, iceCandidates: [], dtlsParameters: {} }
      },
      async sfuLigarTransporte(transporte) {
        pedidosSfu.push(`transport.connect:${transporte}`)
      },
      async sfuProduzir(_t, _kind, _rtp, fonte) {
        pedidosSfu.push(`produce:${fonte ?? "sem-fonte"}`)
        return `p-${fonte ?? "nosso"}`
      },
      async sfuFecharProdutor(produtor) {
        pedidosSfu.push(`produce.close:${produtor}`)
      },
      async sfuConsumir(_t, produtor) {
        pedidosSfu.push(`consume:${produtor}`)
        return { id: `c-${produtor}`, producerId: produtor, kind: "audio" as const, rtpParameters: {} }
      },
      async sfuRetomar(_t, consumidor) {
        pedidosSfu.push(`resume:${consumidor}`)
      },
      // The symmetric case. Missing, any path that reached `largarEcraDe` would blow
      // up with "sfuPausar is not a function", caught by the method's own
      // `try/catch` and reduced to a diagnosis: green on the call that never
      // happened. These tests are not typechecked by anyone.
      async sfuPausar(_t, consumidor) {
        pedidosSfu.push(`pause:${consumidor}`)
      },
    },
  }
}

/** A join announcement, like the one that travels encrypted inside MLS. */
export function anuncioDe(mais: Record<string, unknown> = {}): Payload {
  return { t: "voice.join", at: Date.now(), video: false, sframe: true, alone: false, ...mais } as Payload
}

export function montarBrowser(): void {
  FakePeerConnection.instances = []
  vi.stubGlobal("RTCPeerConnection", FakePeerConnection)
  class MotorQueCifra {
    createEncodedStreams(): unknown {
      return { readable: new ReadableStream(), writable: new WritableStream() }
    }
  }
  vi.stubGlobal("RTCRtpSender", MotorQueCifra)
  vi.stubGlobal("RTCRtpReceiver", MotorQueCifra)
  vi.stubGlobal(
    "MediaStream",
    class {
      readonly tracks: MediaStreamTrack[]
      constructor(tracks: MediaStreamTrack[] = []) {
        this.tracks = [...tracks]
      }
      getTracks(): MediaStreamTrack[] {
        return [...this.tracks]
      }
      getVideoTracks(): MediaStreamTrack[] {
        return this.tracks.filter((faixa) => faixa.kind === "video")
      }
      addTrack(): void {}
      removeTrack(): void {}
    },
  )
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: async () => fakeStream() },
  })
}
