import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import { BridgeContext } from "../../App.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { chaveDaVista } from "../../lib/vistaDoFeed.js"

/*
  Photos in a community feed room (open item of slice J). The compressor is the
  device's own (canvas, WebCodecs): a stand-in here, so the test reads what the
  room composer does with it. Its own tests are in `lib/compressao/`.
*/
const preparadas: { original?: boolean }[] = []
vi.mock("../../lib/compressao/index.js", () => ({
  prepararImagem: async (_ficheiro: Blob, _orcamento: unknown, opcoes: { original?: boolean } = {}) => {
    preparadas.push(opcoes)
    return { dataUrl: "data:image/webp;base64,UklGRg==", bytes: 6, width: 4, height: 3 }
  },
}))
const { SalaDeFeed } = await import("./SalaDeFeed.js")

afterEach(cleanup)
beforeEach(() => {
  preparadas.length = 0
  localStorage.setItem(chaveDaVista("@me:s"), "lista")
})

const postNaSala = vi.fn().mockResolvedValue("novo")
const bridge = {
  social: { react: vi.fn(), comment: vi.fn(), removeComment: vi.fn() },
  channels: { postNaSala, accaoNaSalaDeFeed: vi.fn() },
} as unknown as EnclaveBridge

function montar(): void {
  render(
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <SalaDeFeed channel="!c:s" room="mural" nome="Mural" messages={[]} me="@me:s" nameFor={(s) => s} directory={new Map()} pode={() => false} podePublicar />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>,
  )
}

async function escolher(): Promise<void> {
  const campo = screen.getByLabelText(strings.social.attachImage) as HTMLInputElement
  await act(async () => {
    fireEvent.change(campo, { target: { files: [new File([new Uint8Array([1, 2, 3])], "praia.jpg", { type: "image/jpeg" })] } })
  })
}

describe("SalaDeFeed: photos in a feed room", () => {
  it("a chosen photo goes through the compressor, shows in the draft, and goes out with the post", async () => {
    postNaSala.mockClear()
    montar()
    await escolher()
    expect(preparadas).toHaveLength(1)
    expect(document.querySelector(".draft-image img")?.getAttribute("src")).toBe("data:image/webp;base64,UklGRg==")
    // A photo alone is a post: no text needed.
    fireEvent.click(screen.getByRole("button", { name: strings.social.publish }))
    await waitFor(() => expect(postNaSala).toHaveBeenCalled())
    const [canal, sala, , , extras] = postNaSala.mock.calls[0] as [string, string, string, string[], { media?: unknown[] }]
    expect([canal, sala]).toEqual(["!c:s", "mural"])
    expect(extras.media).toEqual([{ inline: "data:image/webp;base64,UklGRg==", name: "imagem-1", mediaType: "image/webp" }])
    // Sent: the draft is empty again.
    await waitFor(() => expect(document.querySelector(".draft-image")).toBeNull())
  })

  it("a photo can be taken out of the draft", async () => {
    montar()
    await escolher()
    fireEvent.click(screen.getByRole("button", { name: strings.common.remove }))
    expect(document.querySelector(".draft-image")).toBeNull()
  })
})
