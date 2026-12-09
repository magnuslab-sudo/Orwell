import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import type { SocialDraft } from "../../types.js"
import { BridgeContext } from "../../App.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { chaveDaVista } from "../../lib/vistaDoFeed.js"

/*
  The compressor and the video reader are the device's own (WebCodecs, a
  <video>): here they are stand-ins, so the test reads only what the composer
  does with them. Their own tests are in `lib/compressao/` and the browser
  proof `scripts/provar-compressao.mjs`.
*/
const chamadas: { original?: boolean; sinal?: AbortSignal; onProgresso?: (f: number) => void }[] = []
let acabar: (resultado: unknown) => void = () => {}
vi.mock("../../lib/compressao/index.js", () => ({
  podeTranscodificar: async () => true,
  prepararVideo: (_ficheiro: Blob, opcoes: { original?: boolean; sinal?: AbortSignal; onProgresso?: (f: number) => void }) => {
    chamadas.push(opcoes)
    return new Promise((resolver, rejeitar) => {
      acabar = resolver
      opcoes.sinal?.addEventListener("abort", () => rejeitar(new Error("the video compression was cancelled")))
    })
  },
}))
vi.mock("../../lib/videos.js", async (original) => ({
  ...(await original<typeof import("../../lib/videos.js")>()),
  lerVideo: async () => ({ duration: 12, poster: "data:image/png;base64,iVBORw0KGgo=", width: 1920, height: 1080 }),
}))

const { Social } = await import("./Social.js")

afterEach(cleanup)
beforeEach(() => {
  chamadas.length = 0
  localStorage.setItem(chaveDaVista("@me:s"), "lista")
})

const bridge = {
  social: { post: vi.fn(), edit: vi.fn(), remove: vi.fn(), react: vi.fn(), comment: vi.fn(), removeComment: vi.fn() },
  video: { publicar: vi.fn(), cancelar: vi.fn(), estado: vi.fn(), bytes: vi.fn() },
  on: { video: () => () => {} },
} as unknown as EnclaveBridge

let rascunho: SocialDraft = { caption: "", images: [], links: [] }
function Harness(): React.JSX.Element {
  const [draft, setDraft] = useState<SocialDraft>({ caption: "", images: [], links: [] })
  rascunho = draft
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <Social
            feed={[]}
            me="@me:s"
            connection="online"
            connectionDetail={null}
            nameFor={(s) => s}
            directory={new Map()}
            draft={draft}
            onDraft={(patch) => setDraft((c) => ({ ...c, ...patch }))}
          />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>
  )
}

function escolherVideo(bytes = 40 * 1024 * 1024): void {
  const ficheiro = new File([new Uint8Array(16)], "praia.mp4", { type: "video/mp4" })
  Object.defineProperty(ficheiro, "size", { value: bytes })
  const entrada = screen.getByLabelText(strings.social.attachVideo).querySelector("input") as HTMLInputElement
  fireEvent.change(entrada, { target: { files: [ficheiro] } })
}

describe("Social: a video is compressed on the device before it goes", () => {
  it("shows Compressing with progress, then the smaller video goes in the draft", async () => {
    render(<Harness />)
    escolherVideo()
    await act(async () => Promise.resolve())
    expect(screen.getByText(strings.compressao.aComprimir)).toBeTruthy()
    act(() => chamadas[0]?.onProgresso?.(0.5))
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50")
    const pequeno = new Blob([new Uint8Array(8)], { type: "video/mp4" })
    await act(async () => {
      acabar({ blob: pequeno, mediaType: "video/mp4", bytes: 3_000_000, width: 1920, height: 1080, duration: 12, recoded: true })
      await Promise.resolve()
    })
    expect(rascunho.video?.bytes).toBe(3_000_000)
    expect(rascunho.video?.ficheiro).toBe(pequeno)
    expect(chamadas[0]?.original).toBeFalsy()
  })

  it("'Send original' asks for the original instead", async () => {
    render(<Harness />)
    escolherVideo(10 * 1024 * 1024)
    await act(async () => Promise.resolve())
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: strings.compressao.enviarOriginal }))
      await Promise.resolve()
    })
    expect(chamadas[0]?.sinal?.aborted).toBe(true)
    expect(chamadas.at(-1)?.original).toBe(true)
  })

  it("Cancel stops it and nothing goes in the draft", async () => {
    render(<Harness />)
    escolherVideo()
    await act(async () => Promise.resolve())
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: strings.compressao.cancelar }))
      await Promise.resolve()
    })
    expect(chamadas[0]?.sinal?.aborted).toBe(true)
    expect(screen.queryByText(strings.compressao.aComprimir)).toBeNull()
    expect(rascunho.video).toBeUndefined()
  })
})
