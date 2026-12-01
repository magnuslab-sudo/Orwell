import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { sha256 } from "@noble/hashes/sha2.js"
import { toBase64 } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { acabou, ate, doisAparelhos, mensagem, tectosRapidos } from "../../testes/two-devices-history.js"
import * as vault from "../vault.js"

/**
 * A-057: a sibling video arrives whole, as one media response. The requester must
 * not hold more copies of it than it needs: the parts go before the inflate starts,
 * and the base64 is decoded once, for the digest and the store together.
 */
vi.mock("../vault.js", async (original) => {
  const real = await original<typeof import("../vault.js")>()
  return { ...real, base64ParaBytes: vi.fn(real.base64ParaBytes) }
})

setFlagsFromString("--expose-gc")
const gc = runInNewContext("gc") as () => void

describe("a sibling video on the requester", () => {
  let tectos: { repor: () => void }
  const slice = Uint8Array.prototype.slice
  const Descomprimir = globalThis.DecompressionStream
  beforeEach(() => {
    tectos = tectosRapidos()
  })
  afterEach(() => {
    tectos.repor()
    Uint8Array.prototype.slice = slice
    globalThis.DecompressionStream = Descomprimir
  })

  it("decodes the base64 once and drops the parts before the inflate", async () => {
    const video = crypto.getRandomValues(new Uint8Array(30_000))
    const b64 = vault.bytesParaBase64(video)
    const sha = toBase64(sha256(video))
    // Each signal in its own task: a WeakRef keeps its target until the task that made it ends.
    const { a, b } = doisAparelhos((sinal, de) => {
      const para = de === a ? b : a
      setTimeout(() => void para.h.aoSinal({ channel: "!conta:localhost", from: a.porta.eu().address, sinal }), 0)
      return true
    })
    a.contents.history["!dm"] = [mensagem(1)]
    vault.guardarVideo(a.contents, sha, b64, 1_234)
    b.contents.historico = { inicial: { desde: Date.now() } }

    // Every part the requester keeps is a slice made in `#guardarParte`: watch them.
    const partes: WeakRef<Uint8Array>[] = []
    Uint8Array.prototype.slice = function (this: Uint8Array, ...args: [number?, number?]) {
      const copia = slice.apply(this, args) as Uint8Array
      if (args.length === 0 && new Error().stack?.includes("guardarParte")) partes.push(new WeakRef(copia))
      return copia
    } as typeof slice
    // At each inflate: the parts still alive, and how many parts came since the last one.
    const vivasNoInflate: { vivas: number; novas: number }[] = []
    let feitas = 0
    globalThis.DecompressionStream = class extends Descomprimir {
      constructor(formato: CompressionFormat) {
        gc()
        vivasNoInflate.push({ vivas: partes.filter((p) => p.deref() !== undefined).length, novas: partes.length - feitas })
        feitas = partes.length
        super(formato)
      }
    }

    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 8_000)
    a.h.aoDesligar()
    b.h.aoDesligar()

    expect(fim).toBe(true)
    expect(b.contents.videos?.[sha]?.b64).toBe(b64)
    // The video is the response with the most parts: about 30 of 1 KiB. While it inflates,
    // only the last part can still be alive (made in this same task); before, all 30 were.
    const doVideo = vivasNoInflate.reduce((maior, i) => (i.novas > maior.novas ? i : maior))
    expect(doVideo.novas).toBeGreaterThanOrEqual(20)
    expect(doVideo.vivas).toBeLessThanOrEqual(1)
    const decodes = vi.mocked(vault.base64ParaBytes).mock.calls.filter(([texto]) => texto === b64)
    expect(decodes).toHaveLength(1)
  }, 12_000)
})
