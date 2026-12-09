import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { VIDEO_MAX_BYTES } from "@enclave/protocol"
import { formatarBytes } from "../lib/ficheiros.js"
import { en } from "../linguas/en.js"
import { strings } from "../strings.js"
import { EstadoDaCompressao } from "./EstadoDaCompressao.js"

afterEach(cleanup)

describe("EstadoDaCompressao", () => {
  it("shows the progress of an item being compressed, with cancel and send original", () => {
    const onCancelar = vi.fn()
    const onEnviarOriginal = vi.fn()
    render(
      <EstadoDaCompressao
        itens={[{ id: "v1", nome: "praia.mov", estado: "a-comprimir", progresso: 0.42 }]}
        onCancelar={onCancelar}
        onEnviarOriginal={onEnviarOriginal}
      />,
    )
    const barra = screen.getByRole("progressbar")
    expect(barra.getAttribute("aria-valuenow")).toBe("42")
    expect(barra.getAttribute("aria-valuemin")).toBe("0")
    expect(barra.getAttribute("aria-valuemax")).toBe("100")
    expect(screen.getByText(strings.compressao.aComprimir)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: strings.compressao.cancelar }))
    expect(onCancelar).toHaveBeenCalledWith("v1")
    fireEvent.click(screen.getByRole("button", { name: strings.compressao.enviarOriginal }))
    expect(onEnviarOriginal).toHaveBeenCalledWith("v1")
  })

  it("says what a finished item saved, and still offers the original", () => {
    const onEnviarOriginal = vi.fn()
    render(
      <EstadoDaCompressao
        itens={[{ id: "f1", nome: "foto.jpg", estado: "feito", antes: 4_000_000, depois: 380_000 }]}
        onCancelar={() => undefined}
        onEnviarOriginal={onEnviarOriginal}
      />,
    )
    expect(screen.queryByRole("progressbar")).toBeNull()
    expect(screen.getByText(strings.compressao.reduzido(formatarBytes(4_000_000), formatarBytes(380_000)))).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: strings.compressao.enviarOriginal }))
    expect(onEnviarOriginal).toHaveBeenCalledWith("f1")
  })

  it("explains the fallback when this device cannot shrink videos", () => {
    render(
      <EstadoDaCompressao
        itens={[{ id: "v2", nome: "festa.mp4", estado: "original", motivo: "no-webcodecs" }]}
        onCancelar={() => undefined}
        onEnviarOriginal={() => undefined}
      />,
    )
    expect(screen.getByText(strings.compressao.semTranscodificacao(`${Math.round(VIDEO_MAX_BYTES / 1_048_576)} MB`))).toBeTruthy()
    expect(screen.queryByRole("button", { name: strings.compressao.enviarOriginal })).toBeNull()
  })

  it("says the original goes when the person chose it", () => {
    render(
      <EstadoDaCompressao
        itens={[{ id: "v3", nome: "festa.mp4", estado: "original", motivo: "requested" }]}
        onCancelar={() => undefined}
        onEnviarOriginal={() => undefined}
      />,
    )
    expect(screen.getByText(strings.compressao.vaiOOriginal)).toBeTruthy()
  })

  it("renders nothing with no items", () => {
    const { container } = render(<EstadoDaCompressao itens={[]} onCancelar={() => undefined} onEnviarOriginal={() => undefined} />)
    expect(container.firstChild).toBeNull()
  })

  it("has the approved English fallback sentence", () => {
    expect(en.compressao?.semTranscodificacao?.("25 MB")).toBe("This device cannot shrink videos. The original goes, up to 25 MB.")
  })
})
