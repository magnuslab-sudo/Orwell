import { afterEach, describe, expect, it, vi } from "vitest"
import { somDaCapturaLevaAChamada, somLevaAChamada } from "./somSemChamada.js"

/**
 * The echo bug of 1.3.39: system audio from a screen or a window holds the call
 * voices unless the browser restricted the capture to other sounds.
 */
describe("somLevaAChamada", () => {
  it("um separador nunca leva a chamada", () => {
    expect(somLevaAChamada({ superficie: "browser", restricaoAplicada: undefined, restricaoSuportada: false })).toBe(false)
  })

  it.each(["monitor", "window"])("%s com a restrição aplicada: não leva", (superficie) => {
    expect(somLevaAChamada({ superficie, restricaoAplicada: true, restricaoSuportada: true })).toBe(false)
  })

  it.each(["monitor", "window"])("%s com a restrição recusada: leva", (superficie) => {
    expect(somLevaAChamada({ superficie, restricaoAplicada: false, restricaoSuportada: true })).toBe(true)
  })

  it("um browser que não conhece a restrição, no ecrã inteiro: leva", () => {
    expect(somLevaAChamada({ superficie: "monitor", restricaoAplicada: undefined, restricaoSuportada: false })).toBe(true)
  })

  it("um browser que a conhece mas não a diz nos ajustes: não leva (foi pedida)", () => {
    expect(somLevaAChamada({ superficie: "window", restricaoAplicada: undefined, restricaoSuportada: true })).toBe(false)
  })

  it("superfície desconhecida: o som fica (não há como o saber)", () => {
    expect(somLevaAChamada({ superficie: undefined, restricaoAplicada: undefined, restricaoSuportada: undefined })).toBe(false)
  })
})

describe("somDaCapturaLevaAChamada, das faixas reais", () => {
  afterEach(() => vi.unstubAllGlobals())

  const faixa = (ajustes: Record<string, unknown>): MediaStreamTrack => ({ getSettings: () => ajustes }) as unknown as MediaStreamTrack

  it("lê a superfície da imagem e a restrição do som", () => {
    vi.stubGlobal("navigator", { mediaDevices: { getSupportedConstraints: () => ({ restrictOwnAudio: true }) } })
    expect(somDaCapturaLevaAChamada(faixa({ displaySurface: "monitor" }), faixa({ restrictOwnAudio: false }))).toBe(true)
    expect(somDaCapturaLevaAChamada(faixa({ displaySurface: "monitor" }), faixa({ restrictOwnAudio: true }))).toBe(false)
    expect(somDaCapturaLevaAChamada(faixa({ displaySurface: "monitor" }), faixa({}))).toBe(false)
  })

  it("um Chrome antigo (sem a restrição nos suportados), ecrã inteiro: leva", () => {
    vi.stubGlobal("navigator", { mediaDevices: { getSupportedConstraints: () => ({ width: true }) } })
    expect(somDaCapturaLevaAChamada(faixa({ displaySurface: "monitor" }), faixa({}))).toBe(true)
  })

  it("getSettings que rebenta conta como nada dito", () => {
    const partida = { getSettings: () => { throw new Error("x") } } as unknown as MediaStreamTrack
    expect(somDaCapturaLevaAChamada(partida, partida)).toBe(false)
  })
})
