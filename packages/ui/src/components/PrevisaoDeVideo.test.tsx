import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { EnclaveBridge } from "../bridge.js"
import type { MediaItem } from "../types.js"
import { BridgeContext } from "../App.js"
import { strings } from "../strings.js"
import { EmChamadaContext, PrevisaoDeVideo } from "./PrevisaoDeVideo.js"

/** A hand-driven IntersectionObserver: the test says how much is on screen. */
let observado: ((racio: number) => void) | null = null
class VigiaFalso {
  constructor(private readonly cb: IntersectionObserverCallback) {
    observado = (racio) => this.cb([{ intersectionRatio: racio, isIntersecting: racio > 0 } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}

const estado = vi.fn()
const bytes = vi.fn()
const bridge = { video: { estado, bytes, publicar: vi.fn(), cancelar: vi.fn() } } as unknown as EnclaveBridge
const ITEM: MediaItem = { name: "v.mp4", mediaType: "video/mp4", partes: { n: 1, sha256: "a".repeat(64), bytes: 10 }, duration: 5 }

function montar(props: Partial<React.ComponentProps<typeof PrevisaoDeVideo>> = {}): void {
  render(
    <BridgeContext.Provider value={bridge}>
      <PrevisaoDeVideo item={ITEM} ligada movimentoReduzido={false} {...props} />
    </BridgeContext.Provider>,
  )
}

beforeEach(() => {
  observado = null
  vi.useFakeTimers()
  vi.stubGlobal("IntersectionObserver", VigiaFalso)
  URL.createObjectURL = vi.fn(() => "blob:previsao")
  URL.revokeObjectURL = vi.fn()
  estado.mockReset().mockResolvedValue({ fase: "pronto" })
  bytes.mockReset().mockResolvedValue(new Uint8Array([1, 2, 3]))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function verDurante(racio: number, ms: number): Promise<void> {
  await act(async () => {
    observado?.(racio)
    vi.advanceTimersByTime(ms)
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe("PrevisaoDeVideo: a muted preview, only from bytes already on this device", () => {
  it("starts muted after 500 ms at 60 % on screen, with its label and a pause control", async () => {
    montar()
    await verDurante(0.7, 600)
    const video = document.querySelector("video") as HTMLVideoElement
    expect(video).not.toBeNull()
    expect(video.muted).toBe(true)
    expect(screen.getByText(strings.feed.previsaoSemSom)).toBeTruthy()
    expect(screen.getByRole("button", { name: strings.feed.pararPrevisao })).toBeTruthy()
  })

  it("never asks anyone for bytes: without them on the device, nothing plays", async () => {
    estado.mockResolvedValue({ fase: "sem-bytes" })
    montar()
    await verDurante(0.9, 600)
    expect(bytes).not.toHaveBeenCalled()
    expect(document.querySelector("video")).toBeNull()
  })

  it("a glance under 500 ms starts nothing", async () => {
    montar()
    await verDurante(0.9, 200)
    await verDurante(0.1, 600)
    expect(estado).not.toHaveBeenCalled()
  })

  it("stops when less than 30 % is on screen", async () => {
    montar()
    await verDurante(0.8, 600)
    expect(document.querySelector("video")).not.toBeNull()
    await verDurante(0.2, 10)
    expect(document.querySelector("video")).toBeNull()
  })

  it("does not start with reduced motion (tap only), with the switch off, or with Save-Data", async () => {
    montar({ movimentoReduzido: true })
    await verDurante(0.9, 600)
    cleanup()
    observado = null
    montar({ ligada: false })
    await verDurante(0.9, 600)
    cleanup()
    observado = null
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true })
    try {
      montar()
      await verDurante(0.9, 600)
    } finally {
      delete (navigator as { connection?: unknown }).connection
    }
    expect(estado).not.toHaveBeenCalled()
  })
})

describe("PrevisaoDeVideo during a call", () => {
  it("does not start while this device is in a call, and starts again after it", async () => {
    const { rerender } = render(
      <BridgeContext.Provider value={bridge}>
        <EmChamadaContext.Provider value={true}>
          <PrevisaoDeVideo item={ITEM} ligada movimentoReduzido={false} />
        </EmChamadaContext.Provider>
      </BridgeContext.Provider>,
    )
    await verDurante(0.9, 600)
    expect(estado).not.toHaveBeenCalled()
    rerender(
      <BridgeContext.Provider value={bridge}>
        <EmChamadaContext.Provider value={false}>
          <PrevisaoDeVideo item={ITEM} ligada movimentoReduzido={false} />
        </EmChamadaContext.Provider>
      </BridgeContext.Provider>,
    )
    await verDurante(0.9, 600)
    expect(estado).toHaveBeenCalled()
  })

  it("a preview that plays stops when a call starts", async () => {
    const arvore = (chamada: boolean): React.JSX.Element => (
      <BridgeContext.Provider value={bridge}>
        <EmChamadaContext.Provider value={chamada}>
          <PrevisaoDeVideo item={ITEM} ligada movimentoReduzido={false} />
        </EmChamadaContext.Provider>
      </BridgeContext.Provider>
    )
    const { rerender, container } = render(arvore(false))
    await verDurante(0.9, 600)
    expect(container.querySelector("[data-a-tocar]")).toBeTruthy()
    await act(async () => rerender(arvore(true)))
    expect(container.querySelector("[data-a-tocar]")).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:previsao")
  })
})

