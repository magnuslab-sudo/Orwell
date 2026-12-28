import type { Payload } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ALICE, CANAL, faixa, fakeStream, montarBrowser, pausa, ponte, type Ponte } from "../testes/chamada-falsa.js"
import { Call } from "./call.js"

/** What stops when the person says so: leaving (J-6), shares (J-3, J-7), a timeout (J-10), and a call that is up but not announced (J-4). */

const esperas = Call.ESPERAS_DO_ANUNCIO_MS

beforeEach(montarBrowser)
afterEach(() => {
  Call.ESPERAS_DO_ANUNCIO_MS = esperas
})

function chamada(p: Ponte = ponte(ALICE)) {
  const call = new Call(p)
  const eventos: string[] = []
  const erros: string[] = []
  call.on("diagnostic", ({ code }) => eventos.push(code))
  call.on("error", ({ detail }) => erros.push(detail))
  call.on("ended", () => eventos.push("ENDED"))
  return { p, call, eventos, erros }
}

/** A promise opened by hand. */
function porta(): { abrir: () => void; passar: Promise<void> } {
  let abrir!: () => void
  const passar = new Promise<void>((resolver) => (abrir = resolver))
  return { abrir, passar }
}

function comEcra(escolher: () => Promise<void> = async () => {}): MediaStreamTrack[] {
  const faixas: MediaStreamTrack[] = []
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () => fakeStream(),
      // This pretend browser gives no screen sound, and the call says so: not what is measured here.
      getDisplayMedia: async () => {
        await escolher()
        const video = faixa("video")
        faixas.push(video)
        return { id: "ecra", getTracks: () => [video], getVideoTracks: () => [video], getAudioTracks: () => [] }
      },
    },
  })
  return faixas
}

/** The server holds the answer to each `produce` of this source until its door opens. */
function produzirDevagar(p: Ponte, fonte: string): (() => void)[] {
  const portas: (() => void)[] = []
  const original = p.sfu!.sfuProduzir
  let numero = 0
  p.sfu!.sfuProduzir = async (...argumentos) => {
    if (argumentos[3] !== fonte) return original(...argumentos)
    const { abrir, passar } = porta()
    portas.push(abrir)
    await passar
    await original(...argumentos)
    return `p-${fonte}-${++numero}`
  }
  return portas
}

const deFonte = (p: Ponte, fonte: string): string[] => p.pedidosSfu.filter((cada) => cada.includes(fonte))
const anuncios = (p: Ponte): Payload[] => p.sent.filter((cada) => cada.t === "voice.join")

describe("a share stopped before the server answered (J-3)", () => {
  it("the screen that arrives late is closed, and the next share works", async () => {
    const p = ponte(ALICE)
    const portas = produzirDevagar(p, "ecra")
    const faixas = comEcra()
    const { call, erros } = chamada(p)
    await call.join(CANAL)

    const primeira = call.startScreenShare()
    await pausa()
    await call.stopScreenShare()
    expect(faixas[0]!.readyState).toBe("ended")

    // Again, with the first one still on its way: the server takes one screen at a time.
    const segunda = call.startScreenShare()
    await pausa()
    expect(portas).toHaveLength(1)
    portas[0]!()
    expect(await primeira).toBe(false)
    await pausa()
    expect(deFonte(p, "ecra")).toEqual(["produce:ecra", "produce.close:p-ecra-1"])
    portas[1]!()
    expect(await segunda).toBe(true)
    expect(faixas[1]!.readyState).toBe("live")

    await call.stopScreenShare()
    expect(deFonte(p, "ecra")).toEqual(["produce:ecra", "produce.close:p-ecra-1", "produce:ecra", "produce.close:p-ecra-2"])
    expect(anuncios(p).at(-1)).not.toHaveProperty("screen")
    expect(erros.filter((cada) => cada !== "the browser did not give the screen sound")).toEqual([])
    await call.leave()
  })

  it("the music that arrives late is closed, and the next Play works", async () => {
    const p = ponte(ALICE)
    const portas = produzirDevagar(p, "musica")
    const { call, erros } = chamada(p)
    await call.join(CANAL)
    const disco = faixa("audio")
    const primeira = call.partilharMusica(disco, "One")
    await pausa()
    await call.pararMusica()
    // The same track: the player always gives the same one.
    const segunda = call.partilharMusica(disco, "Two")
    await pausa()
    portas[0]!()
    await primeira
    await pausa()
    expect(deFonte(p, "musica")).toEqual(["produce:musica", "produce.close:p-musica-1"])
    portas[1]!()
    expect(await segunda).toBe(true)
    expect(call.musica).toEqual({ aTocar: "Two" })
    await call.pararMusica()
    expect(deFonte(p, "musica").at(-1)).toBe("produce.close:p-musica-2")
    expect(erros).toEqual([])
    await call.leave()
  })
})

describe("the announcement fails with the call up (J-4)", () => {
  it("the join stays, and the announcement goes out when it can", async () => {
    Call.ESPERAS_DO_ANUNCIO_MS = [10, 10, 10]
    const p = ponte(ALICE)
    const original = p.sendSignal.bind(p)
    let falhas = 2
    p.sendSignal = async (canal, payload) => {
      if (falhas-- > 0) throw new Error("offline")
      return original(canal, payload)
    }
    const { call, erros } = chamada(p)
    await call.join(CANAL)
    expect(call.active).toBe(true)
    await vi.waitFor(() => expect(anuncios(p)).toHaveLength(1))
    await pausa(40)
    expect(anuncios(p)).toHaveLength(1)
    expect(erros).toEqual([])
    await call.leave()
  })

  it("says so when it never goes out, and stops trying when the call ends", async () => {
    Call.ESPERAS_DO_ANUNCIO_MS = [5, 5]
    const p = ponte(ALICE)
    const enviar = vi.fn(async () => {
      throw new Error("offline")
    })
    p.sendSignal = enviar
    const { call, erros } = chamada(p)
    await call.join(CANAL)
    await vi.waitFor(() => expect(erros).toEqual(["could not announce you in the call"]))
    expect(call.active).toBe(true)
    await call.leave()
    const depois = enviar.mock.calls.length
    await pausa(40)
    expect(enviar.mock.calls.length).toBe(depois)
  })
})

describe("leaving is now (J-6)", () => {
  it("with the engine entering: the microphone stops at once and the server hears the goodbye after its answer", async () => {
    const p = ponte(ALICE)
    const { abrir, passar } = porta()
    const original = p.sfu!.sfuEntrarNoAmbito
    p.sfu!.sfuEntrarNoAmbito = async (...argumentos) => {
      await passar
      return original(...argumentos)
    }
    const captura = fakeStream()
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => captura } })
    const { call, erros, eventos } = chamada(p)
    const entrada = call.join(CANAL)
    await pausa()
    const saida = call.leave()
    expect(captura.getTracks()[0]!.readyState).toBe("ended")
    abrir()
    await entrada
    await saida
    expect(p.pedidosSfu.at(-1)).toMatch(/^scope\.leave/)
    expect(p.pedidosSfu.some((cada) => cada.startsWith("produce"))).toBe(false)
    expect(anuncios(p)).toHaveLength(0)
    expect(erros).toEqual([])
    expect(eventos.filter((cada) => cada === "ENDED")).toHaveLength(1)
    expect(call.active).toBe(false)
  })

  it("with the permission dialog open: it does not wait, and what opens later is stopped", async () => {
    let abrir!: (fluxo: MediaStream) => void
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => new Promise((resolver) => (abrir = resolver)) } })
    const { call, erros, p } = chamada()
    const entrada = call.join(CANAL)
    await pausa()
    await call.leave()
    await entrada
    expect(call.active).toBe(false)
    const captura = fakeStream()
    abrir(captura)
    await pausa()
    expect(captura.getTracks()[0]!.readyState).toBe("ended")
    expect(erros).toEqual([])
    expect(p.pedidosSfu).toEqual([])
  })

  it("during a rebuild: nothing we send survives it, and no attempt follows", async () => {
    const captura = fakeStream()
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => captura } })
    const p = ponte(ALICE)
    const { call, erros } = chamada(p)
    await call.join(CANAL)
    const { abrir, passar } = porta()
    const original = p.sfu!.sfuEntrarNoAmbito
    p.sfu!.sfuEntrarNoAmbito = async (...argumentos) => {
      await passar
      return original(...argumentos)
    }
    const refazer = call.ligacaoVoltou()
    await pausa()
    const saida = call.leave()
    expect(captura.getTracks()[0]!.readyState).toBe("ended")
    const pedidos = p.pedidosSfu.length
    abrir()
    await refazer
    await saida
    expect(p.pedidosSfu.slice(pedidos).filter((cada) => !cada.startsWith("scope."))).toEqual([])
    expect(erros).toEqual([])
    expect(call.active).toBe(false)
  })

  it("a join asked for after leaving is a join, and the one before it says nothing", async () => {
    let abrir!: (fluxo: MediaStream) => void
    const pedidos = vi
      .fn<() => Promise<MediaStream>>()
      .mockImplementationOnce(() => new Promise((resolver) => (abrir = resolver)))
      .mockImplementation(async () => fakeStream())
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: pedidos } })
    const { call } = chamada()
    const primeira = call.join(CANAL)
    await pausa()
    void call.leave()
    const segunda = call.join(CANAL, { room: "sala" })
    await primeira
    await segunda
    expect(call.active).toBe(true)
    abrir(fakeStream())
    await pausa()
    expect(call.active).toBe(true)
    await call.leave()
  })

  it("a join that was only waiting in the queue ends without opening the microphone", async () => {
    const microfone = vi.fn(async () => fakeStream())
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: microfone } })
    const { call, eventos } = chamada()
    const entrada = call.join(CANAL)
    const saida = call.leave()
    await entrada
    await saida
    expect(microfone).not.toHaveBeenCalled()
    expect(eventos).toContain("ENDED")
  })
})

describe("the picker of one room does not share in another (J-7)", () => {
  it("the same channel, another voice room: the capture is dropped", async () => {
    const { abrir, passar } = porta()
    const faixas = comEcra(() => passar)
    const { p, call } = chamada()
    await call.join(CANAL, { room: "uma" })
    const partilha = call.startScreenShare()
    await pausa()
    await call.join(CANAL, { room: "outra" })
    abrir()
    expect(await partilha).toBe(false)
    expect(faixas[0]!.readyState).toBe("ended")
    expect(deFonte(p, "ecra")).toEqual([])
    await call.leave()
  })
})

describe("timed out means no sound of any kind (J-10)", () => {
  it("stops the music that plays, refuses to start it, and lets it back after", async () => {
    const p = ponte(ALICE)
    let calado: number | null = null
    ;(p as { caladoAte?: () => number | null }).caladoAte = () => calado
    const { call, erros } = chamada(p)
    await call.join(CANAL)
    expect(await call.partilharMusica(faixa("audio"), "One")).toBe(true)

    calado = Date.now() + 60_000
    call.reverSilencios()
    await vi.waitFor(() => expect(deFonte(p, "musica").at(-1)).toBe("produce.close:p-musica"))
    expect(call.musica).toBeNull()
    expect(await call.partilharMusica(faixa("audio"), "Two")).toBe(false)
    expect(erros).toEqual(["you are timed out in this community"])
    expect(deFonte(p, "musica")).toHaveLength(2)

    calado = null
    call.reverSilencios()
    expect(await call.partilharMusica(faixa("audio"), "Three")).toBe(true)
    await call.leave()
  })

  it("does not share a screen chosen while the timeout began", async () => {
    const p = ponte(ALICE)
    let calado: number | null = null
    ;(p as { caladoAte?: () => number | null }).caladoAte = () => calado
    const { abrir, passar } = porta()
    const faixas = comEcra(() => passar)
    const { call } = chamada(p)
    await call.join(CANAL)
    const partilha = call.startScreenShare()
    await pausa()
    calado = Date.now() + 60_000
    abrir()
    expect(await partilha).toBe(false)
    expect(faixas[0]!.readyState).toBe("ended")
    await call.leave()
  })
})
