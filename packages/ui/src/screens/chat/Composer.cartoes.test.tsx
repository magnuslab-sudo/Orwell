import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import type { EnclaveBridge } from "../../bridge.js"
import { BridgeContext } from "../../App.js"
import { strings } from "../../strings.js"
import { AttachmentDrafts } from "../../lib/attachmentDrafts.js"
import { esquecerCartoesDaSessao } from "./LinkAttach.js"
import { Composer } from "./Composer.js"

/**
 * Link cards in the message box (1.4.17).
 *
 *  - No card, and no request, for an address in a spoiler, in code, in a
 *    command, or with no dot in its host.
 *  - The same address is asked for once per session, in every room.
 *  - A card closed with "x" does not go with the message, also when its
 *    request answers after the "x".
 *  - Attachments and the card do not follow the person to another room.
 */

const hostPreview = vi.fn<(url: string) => Promise<{ title?: string; description?: string; image?: string }>>()
const bridge = { social: { linkPreview: hostPreview } } as unknown as EnclaveBridge

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  hostPreview.mockReset()
  esquecerCartoesDaSessao()
})

function Harness({ onSend, conversa = "!a:s\u0000" }: { onSend: (body: string, extras?: unknown) => void; conversa?: string }): React.JSX.Element {
  const [value, setValue] = useState("")
  return (
    <BridgeContext.Provider value={bridge}>
      <Composer connection="online" value={value} onChange={setValue} onSend={onSend} conversa={conversa} />
    </BridgeContext.Provider>
  )
}

const box = (): HTMLTextAreaElement => screen.getByPlaceholderText(strings.chat.composerPlaceholder) as HTMLTextAreaElement
const escrever = (texto: string): void => void fireEvent.change(box(), { target: { value: texto } })
const enviar = (): void => void fireEvent.submit(box().closest("form")!)
const ligacoesDe = (onSend: ReturnType<typeof vi.fn>, n = 0): unknown => (onSend.mock.calls[n]?.[1] as { links?: unknown } | undefined)?.links
/** Past the delay after the last key (700 ms). */
const esperarPelaBusca = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 850)))

describe("Composer: which address gets a card (R1-07)", () => {
  it.each([
    ["a spoiler", "||https://exemplo.pt/segredo||"],
    ["code", "`https://exemplo.pt/codigo`"],
    ["a command", "/topic https://exemplo.pt/tema"],
    ["a host with no dot", "https://a"],
  ])("an address in %s gets no card and no request, and goes as text", async (_onde, texto) => {
    hostPreview.mockResolvedValue({ title: "Um título" })
    const onSend = vi.fn()
    render(<Harness onSend={onSend} />)
    escrever(texto)
    await esperarPelaBusca()
    expect(hostPreview).not.toHaveBeenCalled()
    expect(document.querySelector(".link-attach, .link-card")).toBeNull()
    if (!texto.startsWith("/")) {
      enviar()
      expect(onSend).toHaveBeenCalledTimes(1)
      expect(ligacoesDe(onSend)).toBeUndefined()
    }
  })

  it("the same address is asked for once: again in the next message, and in another room", async () => {
    hostPreview.mockResolvedValue({ title: "Um título" })
    const onSend = vi.fn()
    const { rerender } = render(<Harness onSend={onSend} />)
    escrever("vê https://exemplo.pt/artigo")
    await esperarPelaBusca()
    await waitFor(() => expect(screen.getByText("Um título")).toBeTruthy())
    expect(hostPreview).toHaveBeenCalledTimes(1)
    enviar()
    expect(ligacoesDe(onSend)).toEqual([{ url: "https://exemplo.pt/artigo", kind: "link", title: "Um título" }])

    escrever("outra vez https://exemplo.pt/artigo")
    await esperarPelaBusca()
    expect(screen.getByText("Um título")).toBeTruthy()
    rerender(<Harness onSend={onSend} conversa={"!b:s\u0000"} />)
    escrever("e aqui https://exemplo.pt/artigo")
    await esperarPelaBusca()
    expect(screen.getByText("Um título")).toBeTruthy()
    expect(hostPreview).toHaveBeenCalledTimes(1)
  })
})

describe("Composer: a card closed with x does not go with the message (R1-08)", () => {
  it("the request answers after the x, and Enter sends the text with no card", async () => {
    let responder: (valor: { title: string; description: string }) => void = () => {}
    hostPreview.mockImplementation(() => new Promise((resolve) => (responder = resolve)))
    const onSend = vi.fn()
    render(<Harness onSend={onSend} />)
    escrever("vê https://exemplo.pt/artigo")
    await esperarPelaBusca()
    expect(hostPreview).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: strings.chat.linkPreviewDrop }))
    await act(async () => {
      responder({ title: "Título que ninguém pediu", description: "Descrição" })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.queryByText("Título que ninguém pediu")).toBeNull()
    enviar()
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(onSend.mock.calls[0]?.[0]).toBe("vê https://exemplo.pt/artigo")
    expect(ligacoesDe(onSend)).toBeUndefined()
  })
})

describe("Composer: attachments stay in the room where they were added (R1-25)", () => {
  it("a file added in one room is not in the box of the next room, and Enter there sends no attachment", async () => {
    const onSend = vi.fn()
    const { rerender } = render(<Harness onSend={onSend} />)
    const ficheiro = new File(["conteúdo"], "notas.txt", { type: "text/plain" })
    const entrada = document.querySelector<HTMLInputElement>('input[type="file"]:not([accept^="image"])') ?? document.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!
    fireEvent.change(entrada, { target: { files: [ficheiro] } })
    await waitFor(() => expect(screen.getByText("notas.txt")).toBeTruthy())

    rerender(<Harness onSend={onSend} conversa={"!b:s\u0000"} />)
    // Never drawn in the next room, not even for a frame.
    expect(screen.queryByText("notas.txt")).toBeNull()
    escrever("só texto")
    enviar()
    expect(onSend).toHaveBeenCalledTimes(1)
    expect((onSend.mock.calls[0]?.[1] as { files?: unknown } | undefined)?.files).toBeUndefined()
  })

  const attach = (name: string): void => {
    const input = document.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!
    fireEvent.change(input, { target: { files: [new File(["x"], name, { type: "text/plain" })] } })
  }

  it("the file is still there on the way back, and goes from there; the next room stays empty (C-7)", async () => {
    const onSend = vi.fn()
    const { rerender } = render(<Harness onSend={onSend} />)
    attach("notas.txt")
    await waitFor(() => expect(screen.getByText("notas.txt")).toBeTruthy())
    rerender(<Harness onSend={onSend} conversa={"!b:s\u0000"} />)
    rerender(<Harness onSend={onSend} />)
    expect(screen.getByText("notas.txt")).toBeTruthy()
    enviar()
    expect((onSend.mock.calls[0]?.[1] as { files: { name: string }[] }).files.map((file) => file.name)).toEqual(["notas.txt"])
    // Sent: it does not come back.
    rerender(<Harness onSend={onSend} conversa={"!b:s\u0000"} />)
    rerender(<Harness onSend={onSend} />)
    expect(screen.queryByText("notas.txt")).toBeNull()
  })

  it("a file still being read when the room changes waits in its room, also with the whole box off the screen (C-7)", async () => {
    const drafts = new AttachmentDrafts()
    const at = (conversa: string): React.JSX.Element => (
      <BridgeContext.Provider value={bridge}>
        <Composer connection="online" value="" onChange={() => {}} onSend={vi.fn()} conversa={conversa} attachmentDrafts={drafts} />
      </BridgeContext.Provider>
    )
    const { rerender, unmount } = render(at("a"))
    attach("um.txt")
    rerender(at("b"))
    await waitFor(() => expect(drafts.get("a").files).toHaveLength(1))
    expect(screen.queryByText("um.txt")).toBeNull()
    attach("dois.txt")
    unmount()
    await waitFor(() => expect(drafts.get("b").files.map((file) => file.name)).toEqual(["dois.txt"]))
    render(at("a"))
    expect(screen.getByText("um.txt")).toBeTruthy()
  })

  it("a card dismissed in one room is offered again in the next, and a card does not cross", async () => {
    hostPreview.mockResolvedValue({ title: "Um título" })
    const onSend = vi.fn()
    const { rerender } = render(<Harness onSend={onSend} />)
    escrever("vê https://exemplo.pt/artigo")
    await esperarPelaBusca()
    await waitFor(() => expect(screen.getByText("Um título")).toBeTruthy())
    fireEvent.click(screen.getByRole("button", { name: strings.chat.linkPreviewDrop }))
    expect(screen.queryByText("Um título")).toBeNull()
    rerender(<Harness onSend={onSend} conversa={"!b:s\u0000"} />)
    // The text is the caller's (the per-channel draft): here the same text stays, and the dismissal does not.
    await waitFor(() => expect(screen.getByText("Um título")).toBeTruthy())
  })
})
