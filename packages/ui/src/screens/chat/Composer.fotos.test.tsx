import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import { BridgeContext } from "../../App.js"

// Count how many decodes run at the same time.
const contagem = vi.hoisted(() => ({ agora: 0, maximo: 0, feitas: 0 }))
vi.mock("../../lib/images.js", async (original) => {
  const real = await original<typeof import("../../lib/images.js")>()
  return {
    ...real,
    compressImage: async () => {
      contagem.agora++
      contagem.maximo = Math.max(contagem.maximo, contagem.agora)
      await new Promise((resolve) => setTimeout(resolve, 5))
      contagem.agora--
      contagem.feitas++
      return { dataUrl: "data:image/jpeg;base64,AAAA", bytes: 3, width: 1, height: 1 }
    },
  }
})

const { Composer } = await import("./Composer.js")

afterEach(cleanup)

const bridge = { social: { linkPreview: vi.fn().mockRejectedValue(new Error("no")) } } as unknown as EnclaveBridge

describe("Composer photos", () => {
  it("photos are decoded one at a time", async () => {
    const { container } = render(
      <BridgeContext.Provider value={bridge}>
        <Composer connection="online" value="" onChange={vi.fn()} onSend={vi.fn()} />
      </BridgeContext.Provider>,
    )
    const campo = container.querySelector('input[accept^="image/"]') as HTMLInputElement
    const fotos = [1, 2, 3, 4].map((n) => new File([new Uint8Array(10)], `foto${n}.jpg`, { type: "image/jpeg" }))
    fireEvent.change(campo, { target: { files: fotos } })
    await waitFor(() => expect(contagem.feitas).toBe(4))
    expect(contagem.maximo).toBe(1)
  })
})
