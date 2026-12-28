import { importSframeKey, readHeader, SframeReceiver, SframeSender } from "@enclave/crypto"
import type { UserAddress } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CifraDeMedia, type FonteDeChaves } from "./media-sframe.js"
import { servirCifraDeMedia, type EscopoDoWorker, type OrdemDeCifra } from "./media-sframe-worker.js"
import { inicioDoBloco, pisoDoRelogio, RESERVA_SFRAME } from "./reserva-sframe.js"

/**
 * No SFrame nonce ever repeats for a key (D-1, D-2, D-9, J-9).
 *
 * The nonce is salt XOR counter, so what these tests collect is the pair
 * (key, counter) of every frame that went out, over restarts and crashes.
 */

const ALICE = "alice@casa" as UserAddress
const BRUNO = "bruno@casa" as UserAddress
const CANAL = "geral"
const material = (semente: number): Uint8Array => new Uint8Array(28).fill(semente)
const BLOCO = 100

/** The disk: what is here survives a crash, what is in memory does not. */
class Disco {
  gravado: Record<string, number> = {}
  /** "ok" writes. "recusa" throws. "cai-antes" never writes or answers. "cai-depois" writes and never answers. */
  modo: "ok" | "recusa" | "cai-antes" | "cai-depois" = "ok"
  reservas: { inicio: number; desde: number | undefined }[] = []

  async reservar(chave: string, desde: number | undefined): Promise<number> {
    if (this.modo === "recusa") throw new Error("vault storage is full")
    if (this.modo === "cai-antes") return new Promise(() => {})
    const inicio = inicioDoBloco(this.gravado[chave], desde, Date.now())
    await Promise.resolve()
    this.gravado[chave] = inicio + RESERVA_SFRAME.bloco
    this.reservas.push({ inicio, desde })
    if (this.modo === "cai-depois") return new Promise(() => {})
    return inicio
  }
}

const estado = { semente: 1 }

function fonte(disco: Disco, criarWorkerDeCifra?: () => Worker): FonteDeChaves {
  return {
    selfAddress: ALICE,
    mediaKey: async (_canal, address) => ({
      keyId: estado.semente,
      senderId: address === ALICE ? 0 : 1,
      material: material(address === ALICE ? estado.semente : 100 + estado.semente),
    }),
    reservarContadorSframe: (canal, keyId, desde) => disco.reservar(`${canal}|${keyId}`, desde),
    ...(criarWorkerDeCifra ? { criarWorkerDeCifra } : {}),
  }
}

/** Everything that went on the wire, in every life. */
let rede: Uint8Array[] = []

async function semRepeticoes(): Promise<number> {
  const vistos = new Set<string>()
  for (const quadro of rede) {
    const cabecalho = readHeader(quadro)
    if (!cabecalho) throw new Error("a frame without a header went out")
    const par = `${cabecalho.keyId}|${cabecalho.senderId}|${cabecalho.counter}`
    expect(vistos.has(par), `nonce repeated: ${par}`).toBe(false)
    vistos.add(par)
  }
  return vistos.size
}

interface Vida {
  cifra: CifraDeMedia
  diagnosticos: string[]
  enviar(quantos: number): Promise<void>
}

/** Every cipher operation still in another thread. On a busy machine they outlive any fixed number of turns. */
const emCurso = new Set<Promise<unknown>>()
for (const nome of ["encrypt", "sign", "importKey", "deriveBits", "deriveKey"] as const) {
  const original = (crypto.subtle[nome] as (...a: unknown[]) => Promise<unknown>).bind(crypto.subtle)
  Object.defineProperty(crypto.subtle, nome, {
    configurable: true,
    value: (...a: unknown[]) => {
      const operacao = original(...a)
      const fim = operacao.then(
        () => void emCurso.delete(fim),
        () => void emCurso.delete(fim),
      )
      emCurso.add(fim)
      return operacao
    },
  })
}

/** Until nothing is being ciphered, and two more turns of the clock find nothing new. */
const respirar = async (): Promise<void> => {
  for (let parado = 0; parado < 2; parado++) {
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await new Promise((pronto) => setTimeout(pronto, 0))
    if (emCurso.size > 0) {
      await Promise.all(emCurso)
      parado = -1
    }
  }
}

/** One start of the app on Chromium: the cipher in the main thread. */
async function vidaDirecta(disco: Disco): Promise<Vida> {
  const diagnosticos: string[] = []
  const cifra = new CifraDeMedia(fonte(disco), (code) => diagnosticos.push(code))
  cifra.canal = CANAL
  let entrar: ReadableStreamDefaultController<{ data: ArrayBuffer }> | undefined
  const sender = {
    createEncodedStreams: () => ({
      readable: new ReadableStream({ start: (c) => void (entrar = c) }),
      writable: new WritableStream({ write: (quadro: { data: ArrayBuffer }) => void rede.push(new Uint8Array(quadro.data)) }),
    }),
  } as unknown as RTCRtpSender
  await cifra.protegerEmissor(sender)
  return {
    cifra,
    diagnosticos,
    async enviar(quantos) {
      for (let i = 0; i < quantos; i++) {
        // Not protected, so there is no transform, and the engine publishes nothing.
        entrar?.enqueue({ data: new Uint8Array([1, 2, 3, i % 256]).buffer })
        if (i % 10 === 9) await respirar()
      }
      await respirar()
    },
  }
}

class PontaComTransform {
  #transform: { worker: WorkerFalso; options: unknown } | null = null
  get transform(): unknown {
    return this.#transform
  }
  set transform(valor: unknown) {
    this.#transform = valor as { worker: WorkerFalso; options: unknown }
  }
}

/** A worker with the real service inside, and messages that take a turn of the clock. */
class WorkerFalso {
  static todos: WorkerFalso[] = []
  morto = false
  mudo = false
  readonly recebidas: OrdemDeCifra[] = []
  readonly #ouvintes = new Map<string, ((evento: unknown) => void)[]>()
  readonly #doServico: ((evento: { data: unknown }) => void)[] = []
  readonly escopo: EscopoDoWorker = {
    onrtctransform: null,
    addEventListener: (_tipo, ouvinte) => this.#doServico.push(ouvinte),
    postMessage: (data) => setTimeout(() => !this.morto && this.emitir("message", { data }), 0),
  }

  constructor() {
    WorkerFalso.todos.push(this)
    servirCifraDeMedia(this.escopo)
  }
  emitir(tipo: string, evento: unknown): void {
    for (const ouvinte of this.#ouvintes.get(tipo) ?? []) ouvinte(evento)
  }
  addEventListener(tipo: string, ouvinte: (evento: unknown) => void): void {
    this.#ouvintes.set(tipo, [...(this.#ouvintes.get(tipo) ?? []), ouvinte])
  }
  postMessage(data: OrdemDeCifra): void {
    this.recebidas.push(data)
    if (this.mudo) return
    setTimeout(() => {
      if (!this.morto) for (const ouvinte of this.#doServico) ouvinte({ data })
    }, 0)
  }
  terminate(): void {
    this.morto = true
  }
}

/** One start of the app on Firefox or Safari: the cipher in the worker. */
async function vidaNoWorker(disco: Disco): Promise<Vida & { ponta: PontaComTransform }> {
  const diagnosticos: string[] = []
  const cifra = new CifraDeMedia(
    fonte(disco, () => new WorkerFalso() as unknown as Worker),
    (code) => diagnosticos.push(code),
  )
  cifra.canal = CANAL
  const ponta = new PontaComTransform()
  await cifra.protegerEmissor(ponta as unknown as RTCRtpSender)
  return {
    cifra,
    diagnosticos,
    ponta,
    async enviar(quantos) {
      for (let feito = 0; feito < quantos; feito += 10) {
        const worker = (ponta.transform as { worker: WorkerFalso } | null)?.worker
        if (!worker || worker.morto) return
        const lote = Math.min(10, quantos - feito)
        let i = 0
        worker.escopo.onrtctransform?.({
          transformer: {
            options: { papel: "emissor" },
            readable: new ReadableStream({
              pull: (c) => (i++ < lote ? c.enqueue({ data: new Uint8Array([1, 2, 3, i]).buffer }) : c.close()),
            }),
            writable: new WritableStream({ write: (quadro) => void rede.push(new Uint8Array(quadro.data)) }),
          },
        })
        await respirar()
        await respirar()
        await respirar()
      }
    },
  }
}

function chromium(): void {
  class Ponta {
    createEncodedStreams(): void {}
  }
  vi.stubGlobal("RTCRtpSender", Ponta)
  vi.stubGlobal("RTCRtpReceiver", Ponta)
}

function firefox(): void {
  vi.stubGlobal("RTCRtpSender", PontaComTransform)
  vi.stubGlobal("RTCRtpReceiver", PontaComTransform)
  vi.stubGlobal(
    "RTCRtpScriptTransform",
    class {
      constructor(
        readonly worker: unknown,
        readonly options: unknown,
      ) {}
    },
  )
}

const esperasDeOrigem = CifraDeMedia.ESPERAS_DA_RESERVA_MS
const prazoDeOrigem = CifraDeMedia.PRAZO_DA_RESERVA_MS

beforeEach(() => {
  RESERVA_SFRAME.bloco = BLOCO
  CifraDeMedia.ESPERAS_DA_RESERVA_MS = [5, 5]
  CifraDeMedia.PRAZO_DA_RESERVA_MS = 60
  estado.semente = 1
  rede = []
  WorkerFalso.todos = []
})

afterEach(() => {
  RESERVA_SFRAME.bloco = 1_000_000
  CifraDeMedia.ESPERAS_DA_RESERVA_MS = esperasDeOrigem
  CifraDeMedia.PRAZO_DA_RESERVA_MS = prazoDeOrigem
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("the block", () => {
  const chave = () => importSframeKey(material(9), 9, 0)

  it("ends: with no other block nothing is encrypted", async () => {
    const emissor = new SframeSender(await chave(), 10, 12)
    await emissor.encrypt(new Uint8Array([1]))
    await emissor.encrypt(new Uint8Array([1]), 1)
    expect(emissor.restantes).toBe(0)
    await expect(emissor.encrypt(new Uint8Array([1]))).rejects.toThrow()
  })

  it("refuses a next block that starts inside what it holds", async () => {
    const emissor = new SframeSender(await chave(), 0, 100)
    expect(emissor.alargar(50, 150)).toBe(false)
    expect(emissor.alargar(100, 200)).toBe(true)
    expect(emissor.alargar(150, 300)).toBe(false)
    expect(emissor.fim).toBe(200)
  })

  it("jumps to a later block, and a receiver follows it", async () => {
    const emissor = new SframeSender(await chave(), 0, 2)
    const receptor = new SframeReceiver(await chave())
    // The size of a jump the clock makes, past 32 bits.
    expect(emissor.alargar(2 ** 41, 2 ** 41 + 5)).toBe(true)
    const contadores: number[] = []
    for (let i = 0; i < 4; i++) {
      const quadro = await emissor.encrypt(new Uint8Array([i]))
      contadores.push(readHeader(quadro)?.counter ?? -1)
      expect(await receptor.decrypt(quadro)).toEqual(new Uint8Array([i]))
    }
    expect(contadores).toEqual([0, 1, 2 ** 41, 2 ** 41 + 1])
  })

  it("the clock floor fits the header for decades, and a mad clock does not use it", () => {
    expect(pisoDoRelogio(Date.UTC(2026, 11, 28))).toBeGreaterThan(0)
    expect(pisoDoRelogio(Date.UTC(2060, 0, 1))).toBeLessThan(2 ** 47)
    expect(pisoDoRelogio(Date.UTC(2020, 0, 1))).toBe(0)
    expect(pisoDoRelogio(Date.UTC(2200, 0, 1))).toBe(0)
  })
})

for (const [nome, preparar, viver] of [
  ["the main thread", chromium, vidaDirecta],
  ["the worker", firefox, vidaNoWorker],
] as const) {
  describe(`a long call, by ${nome}`, () => {
    beforeEach(preparar)

    it("takes the next block before the end, and a restart repeats nothing (D-1)", async () => {
      const disco = new Disco()
      const primeira = await viver(disco)
      await primeira.enviar(350)
      expect(rede.length).toBe(350)
      // No gap inside a call: receivers would drop what arrives out of order around it.
      const contadores = rede.map((quadro) => readHeader(quadro)!.counter)
      expect(Math.max(...contadores) - Math.min(...contadores)).toBe(349)

      const segunda = await viver(disco)
      await segunda.enviar(150)
      expect(await semRepeticoes()).toBe(500)
    })

    for (const modo of ["recusa", "cai-antes", "cai-depois"] as const) {
      it(`a renewal that fails (${modo}) stops the media at the end of the block, and a restart repeats nothing`, async () => {
        const disco = new Disco()
        const primeira = await viver(disco)
        await primeira.enviar(50)
        disco.modo = modo
        await primeira.enviar(200)
        expect(rede.length).toBe(BLOCO)
        expect(primeira.diagnosticos).toContain("sframe-contadores-esgotados")

        disco.modo = "ok"
        const segunda = await viver(disco)
        await segunda.enviar(150)
        expect(await semRepeticoes()).toBe(BLOCO + 150)
      })

      it(`a first reserve that fails (${modo}) sends nothing, and the next life repeats nothing`, async () => {
        const disco = new Disco()
        disco.modo = modo
        const primeira = await viver(disco)
        await primeira.enviar(20)
        expect(rede.length).toBe(0)
        disco.modo = "ok"
        const segunda = await viver(disco)
        await segunda.enviar(20)
        expect(await semRepeticoes()).toBe(20)
      })
    }

    it("a write that the disk confirmed and lost costs skipped counters, not repeated ones", async () => {
      const agora = vi.spyOn(Date, "now")
      agora.mockReturnValue(Date.UTC(2026, 11, 28, 10, 0, 0))
      const disco = new Disco()
      const primeira = await viver(disco)
      await primeira.enviar(90)
      disco.gravado = {} // the power cut
      agora.mockReturnValue(Date.UTC(2026, 11, 28, 10, 0, 1))
      const segunda = await viver(disco)
      await segunda.enviar(90)
      expect(await semRepeticoes()).toBe(180)
    })

    it("a rotation whose reserve fails goes quiet, and comes back by itself with the new key (D-9)", async () => {
      const disco = new Disco()
      const vida = await viver(disco)
      await vida.enviar(10)
      expect(await vida.cifra.receptorDe(BRUNO)).toBe(true)

      disco.modo = "recusa"
      estado.semente = 2
      // Whoever is on the roster is still judged: only our own counters are missing.
      expect(await vida.cifra.rodar([BRUNO])).toEqual([])
      expect(vida.cifra.receptoresDe(BRUNO)).toBe(2)
      await vida.enviar(20)
      expect(rede.length).toBe(10)

      disco.modo = "ok"
      await vi.waitFor(async () => {
        await vida.enviar(10)
        expect(rede.length).toBeGreaterThan(10)
      })
      expect(rede.slice(10).every((quadro) => readHeader(quadro)?.keyId === 2)).toBe(true)
      await semRepeticoes()
    })
  })
}

describe("a worker that fails (J-9)", () => {
  beforeEach(firefox)

  it("is ended and replaced: same endpoints, same keys, a new block", async () => {
    const disco = new Disco()
    const vida = await vidaNoWorker(disco)
    const receptor = new PontaComTransform()
    expect(await vida.cifra.protegerReceptor(receptor as unknown as RTCRtpReceiver, BRUNO)).toBe(true)
    await vida.enviar(30)

    const [velho] = WorkerFalso.todos
    velho!.emitir("error", { message: "boom" })
    expect(velho!.morto).toBe(true)
    await vi.waitFor(() => expect(vida.diagnosticos).toContain("sframe-worker-recuperado"))

    const novo = WorkerFalso.todos[1]
    expect((vida.ponta.transform as { worker: unknown }).worker).toBe(novo)
    expect((receptor.transform as { worker: unknown }).worker).toBe(novo)
    expect(novo!.recebidas.some((ordem) => ordem.t === "receptor" && ordem.address === BRUNO)).toBe(true)
    await vida.enviar(30)
    expect(await semRepeticoes()).toBe(60)
  })

  it("a file that did not load does not wait for the clock, and the next try makes another worker", async () => {
    const disco = new Disco()
    const cifra = new CifraDeMedia(fonte(disco, () => new WorkerFalso() as unknown as Worker))
    cifra.canal = CANAL
    const espera = cifra.prepararEmissor()
    WorkerFalso.todos[0]!.mudo = true
    WorkerFalso.todos[0]!.emitir("error", {})
    expect(await espera).toBe(false)
    expect(await cifra.prepararEmissor()).toBe(true)
    expect(WorkerFalso.todos.length).toBe(2)
  })

  it("two orders with no answer end it, and a worker that always fails is not made for ever", async () => {
    vi.useFakeTimers()
    try {
      const disco = new Disco()
      const diagnosticos: string[] = []
      const cifra = new CifraDeMedia(
        fonte(disco, () => {
          const worker = new WorkerFalso()
          worker.mudo = true
          return worker as unknown as Worker
        }),
        (code) => diagnosticos.push(code),
      )
      cifra.canal = CANAL
      for (let i = 0; i < 30; i++) {
        const tentativa = cifra.prepararEmissor()
        await vi.advanceTimersByTimeAsync(5_001)
        expect(await tentativa).toBe(false)
      }
      expect(WorkerFalso.todos.slice(0, -1).every((worker) => worker.morto)).toBe(true)
      // 150 seconds: at most six in each minute.
      expect(WorkerFalso.todos.length).toBeLessThanOrEqual(18)
      expect(diagnosticos).toContain("sframe-worker-morreu")
    } finally {
      vi.useRealTimers()
    }
  })
})
