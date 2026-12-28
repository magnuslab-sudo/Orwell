import { afterEach, describe, expect, it, vi } from "vitest"
import { useEffect, useState } from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import type { EnclaveBridge, LinkCard } from "../../bridge.js"
import { BridgeContext } from "../../App.js"
import { strings } from "../../strings.js"
import { esquecerCartoesDaSessao, LinkAttach } from "./LinkAttach.js"

afterEach(() => {
  cleanup()
  // The cards live for the session since 1.4.17: each test starts with none.
  esquecerCartoesDaSessao()
  hostPreview.mockReset()
  hostPreview.mockRejectedValue(new Error("o hospedeiro não conseguiu"))
})

/**
 * The host that brings the previews: the main process in Electron, the
 * homeserver on the web. Refuses by default, so each test can say what it wants.
 */
const hostPreview = vi.fn<(url: string) => Promise<{ title?: string; image?: string }>>()
hostPreview.mockRejectedValue(new Error("o hospedeiro não conseguiu"))
const bridge = { social: { linkPreview: hostPreview } } as unknown as EnclaveBridge

const VIDEO = "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
/** A 1×1 PNG, which is what the host returns after fetching it. */
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

/**
 * The support mimics the input box, and is not decoration: the `Composer`
 * throws away the card whenever the address changes, and that rule makes an
 * address grow (`&t=42` written next) look like a new address.
 */
function Harness({ url, registo }: { url: string; registo?: (card: LinkCard | null) => void }): React.JSX.Element {
  const [card, setCard] = useState<LinkCard | null>(null)
  useEffect(() => {
    setCard((atual) => (atual && atual.url === url ? atual : null))
  }, [url])
  return (
    <BridgeContext.Provider value={bridge}>
      <LinkAttach
        url={url}
        card={card}
        onChange={(proximo) => {
          registo?.(proximo)
          setCard(proximo)
        }}
        onDismiss={() => setCard(null)}
      />
    </BridgeContext.Provider>
  )
}

describe("LinkAttach — um vídeo do YouTube não espera por botão nenhum", () => {
  it("o cartão nasce com o endereço, antes de haver um único pedido", async () => {
    // This is what makes the video arrive playable on the other side even for
    // someone who pastes the link and presses Enter the next instant: without the
    // card there are no `links` in the message, and without `links` the reader gets
    // text and nothing else.
    const mudancas: (LinkCard | null)[] = []
    render(<Harness url={VIDEO} registo={(c) => mudancas.push(c)} />)

    expect(mudancas[0]).toEqual({ url: VIDEO, kind: "video" })
    // And it is born BEFORE talking to the host: the wait is theirs, not the card's.
    expect(hostPreview).not.toHaveBeenCalled()
  })

  it("o título e a miniatura entram sozinhos, sem ninguém carregar em nada", async () => {
    // YouTube video and link previews preview
    // automatically.
    hostPreview.mockResolvedValue({ title: "Big Buck Bunny", image: PNG })
    render(<Harness url={VIDEO} />)

    expect(await screen.findByText("Big Buck Bunny", {}, { timeout: 4000 })).toBeTruthy()
    expect(hostPreview).toHaveBeenCalledWith(VIDEO)
    // And no button is left asking for what was already done.
    expect(screen.queryByText(strings.chat.linkPreviewAsk)).toBeNull()
  })

  it("a miniatura que entra são bytes, e nunca um endereço do Google", async () => {
    // The facade draws itself without talking to anyone because the pixels travel
    // inside the encrypted message. A `src` to `i.ytimg.com` would put the request
    // coming out of the browser of WHOEVER READS, without anyone having pressed
    // anything.
    hostPreview.mockResolvedValue({ title: "Big Buck Bunny", image: PNG })
    const { container } = render(<Harness url={VIDEO} />)

    await screen.findByText("Big Buck Bunny", {}, { timeout: 4000 })
    const miniatura = await waitFor(
      () => {
        const alvo = container.querySelector(".facade-thumb")
        if (!alvo) throw new Error("ainda sem miniatura")
        return alvo
      },
      { timeout: 4000 },
    )
    expect(miniatura.getAttribute("src")?.startsWith("data:image/")).toBe(true)
    for (const elemento of container.querySelectorAll("img, iframe")) {
      expect(elemento.getAttribute("src")?.startsWith("data:")).toBe(true)
    }
  })

  it("o mesmo vídeo não se vai buscar duas vezes quando o endereço cresce", async () => {
    // `?t=42` written next is the same video. Without this, each key after the
    // identifier was another request to Google, and the card that had already
    // arrived would vanish with it.
    hostPreview.mockResolvedValue({ title: "Big Buck Bunny" })
    const { rerender } = render(<Harness url={VIDEO} />)
    await screen.findByText("Big Buck Bunny", {}, { timeout: 4000 })

    rerender(<Harness url={`${VIDEO}&t=42`} />)
    expect(await screen.findByText("Big Buck Bunny", {}, { timeout: 4000 })).toBeTruthy()
    expect(hostPreview).toHaveBeenCalledTimes(1)
  })

  it("um vídeo que falhou não se volta a tentar a cada tecla", async () => {
    // Without a saved thumbnail there is nothing to stop the second fetch, and it
    // is the worst combination: the host is down, and even so it takes a request
    // for each letter written after the identifier.
    const { rerender } = render(<Harness url={VIDEO} />)
    await waitFor(() => expect(hostPreview).toHaveBeenCalledTimes(1), { timeout: 4000 })

    rerender(<Harness url={`${VIDEO}&t=42`} />)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(hostPreview).toHaveBeenCalledTimes(1)
  })

  it("uma busca automática que falha deixa o vídeo reproduzível e não interrompe ninguém", async () => {
    // Whoever asked for nothing does not get a warning or fields to fill. And
    // the card stays: a video without a title still has somewhere to tap.
    const mudancas: (LinkCard | null)[] = []
    render(<Harness url={VIDEO} registo={(c) => mudancas.push(c)} />)

    await waitFor(() => expect(hostPreview).toHaveBeenCalled(), { timeout: 4000 })
    await waitFor(() => expect(screen.queryByText(strings.linkCard.fetching)).toBeNull(), { timeout: 4000 })

    expect(mudancas.at(-1)).toEqual({ url: VIDEO, kind: "video" })
    expect(screen.queryByText(strings.linkCard.fetchFailed)).toBeNull()
    expect(document.querySelector(".link-attach-manual")).toBeNull()
  })
})

describe("LinkAttach: every link enters on its own (1.4.16, F14)", () => {
  it("a generic link gets its card with no tap, once, after the last key", async () => {
    hostPreview.mockResolvedValue({ title: "Um artigo", image: PNG })
    const mudancas: (LinkCard | null)[] = []
    render(<Harness url="https://exemplo.pt/artigo" registo={(c) => mudancas.push(c)} />)
    // The cold card is born at once: the domain and the address, never an empty box.
    expect(mudancas[0]).toEqual({ url: "https://exemplo.pt/artigo", kind: "link" })
    expect(screen.queryByText(strings.chat.linkPreviewAsk)).toBeNull()
    await waitFor(() => expect(screen.getByText("Um artigo")).toBeTruthy(), { timeout: 3000 })
    expect(hostPreview).toHaveBeenCalledTimes(1)
    expect(hostPreview).toHaveBeenCalledWith("https://exemplo.pt/artigo")
    const ultimo = mudancas[mudancas.length - 1]
    expect(ultimo?.title).toBe("Um artigo")
    expect(String(ultimo?.thumbnail)).toMatch(/^data:image\//)
  })

  it("a page with no image keeps the title and the domain", async () => {
    hostPreview.mockResolvedValue({ title: "Só texto" })
    const { container } = render(<Harness url="https://exemplo.pt/texto" />)
    await waitFor(() => expect(screen.getByText("Só texto")).toBeTruthy(), { timeout: 3000 })
    expect(container.querySelector(".link-site")?.textContent).toContain("exemplo.pt")
    expect(container.querySelector(".link-thumb")).toBeNull()
  })

  it("a page that refuses leaves the card with the domain, and a second try by hand", async () => {
    const { container } = render(<Harness url="https://bloqueia.pt/" />)
    await waitFor(() => expect(hostPreview).toHaveBeenCalledTimes(1), { timeout: 3000 })
    await waitFor(() => expect(screen.getByText(strings.chat.linkPreviewAsk)).toBeTruthy())
    expect(container.querySelector(".link-site")?.textContent).toContain("bloqueia.pt")
    // The automatic try says nothing: it does not interrupt the writer.
    expect(screen.queryByText(strings.linkCard.fetchFailed)).toBeNull()
  })

  it("a domain that only looks like YouTube is a plain link, not a video", async () => {
    const mudancas: (LinkCard | null)[] = []
    render(<Harness url="https://youtube.com.exemplo.pt/watch?v=aqz-KE-bpKQ" registo={(c) => mudancas.push(c)} />)
    expect(mudancas[0]?.kind).toBe("link")
    await waitFor(() => expect(hostPreview).toHaveBeenCalledWith("https://youtube.com.exemplo.pt/watch?v=aqz-KE-bpKQ"), { timeout: 3000 })
  })
})

describe("LinkAttach: an answer that comes late (R1-08)", () => {
  it("A, then B, then A again, with B answering late: the card of A is not replaced by B's", async () => {
    const respostas = new Map<string, (valor: { title: string }) => void>()
    hostPreview.mockImplementation((alvo) => new Promise((resolve) => respostas.set(alvo, resolve)))
    const A = "https://a.exemplo.pt/um"
    const B = "https://b.exemplo.pt/dois"
    const cartoes: (LinkCard | null)[] = []
    const { rerender } = render(<Harness url={A} registo={(c) => cartoes.push(c)} />)
    await waitFor(() => expect(respostas.has(A)).toBe(true), { timeout: 3000 })
    rerender(<Harness url={B} registo={(c) => cartoes.push(c)} />)
    await waitFor(() => expect(respostas.has(B)).toBe(true), { timeout: 3000 })
    rerender(<Harness url={A} registo={(c) => cartoes.push(c)} />)
    respostas.get(B)!({ title: "Título de B" })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(cartoes.some((c) => c?.url === A && c.title === "Título de B")).toBe(false)
    expect(cartoes.every((c) => c === null || c.url !== B || c.title === undefined)).toBe(true)
    expect(screen.queryByText("Título de B")).toBeNull()
    // What came for B is kept: back at B, its card needs no second request.
    rerender(<Harness url={B} registo={(c) => cartoes.push(c)} />)
    await waitFor(() => expect(screen.getByText("Título de B")).toBeTruthy())
    expect(hostPreview.mock.calls.filter(([alvo]) => alvo === B)).toHaveLength(1)
  })
})

describe("LinkAttach: a failure does not stay for the session (C-3)", () => {
  const PAGE = "https://exemplo.pt/instavel"

  it("the first request fails: the next card of the same address asks again and gets its title", async () => {
    hostPreview.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ title: "Voltou" })
    const { unmount } = render(<Harness url={PAGE} />)
    await waitFor(() => expect(screen.getByText(strings.chat.linkPreviewAsk)).toBeTruthy(), { timeout: 3000 })
    unmount()
    render(<Harness url={PAGE} />)
    await waitFor(() => expect(screen.getByText("Voltou")).toBeTruthy(), { timeout: 3000 })
    expect(hostPreview).toHaveBeenCalledTimes(2)
  })

  it("a page that answers with nothing is not asked again, and the next card still has the button", async () => {
    hostPreview.mockResolvedValue({})
    const { unmount } = render(<Harness url={PAGE} />)
    await waitFor(() => expect(screen.getByText(strings.chat.linkPreviewAsk)).toBeTruthy(), { timeout: 3000 })
    unmount()
    render(<Harness url={PAGE} />)
    await waitFor(() => expect(screen.getByText(strings.chat.linkPreviewAsk)).toBeTruthy())
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(hostPreview).toHaveBeenCalledTimes(1)
  })

  it("the request is on its way when the card mounts again: one request, and the card gets the title", async () => {
    let answer!: (value: { title: string }) => void
    hostPreview.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const { unmount } = render(<Harness url={PAGE} />)
    await waitFor(() => expect(hostPreview).toHaveBeenCalledTimes(1), { timeout: 3000 })
    unmount()
    render(<Harness url={PAGE} />)
    answer({ title: "Chegou depois" })
    await waitFor(() => expect(screen.getByText("Chegou depois")).toBeTruthy())
    expect(hostPreview).toHaveBeenCalledTimes(1)
  })

  it("an answer that comes after the memory was cleared is not kept (C-8)", async () => {
    let answer!: (value: { title: string }) => void
    hostPreview.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const { unmount } = render(<Harness url={PAGE} />)
    await waitFor(() => expect(hostPreview).toHaveBeenCalledTimes(1), { timeout: 3000 })
    unmount()
    esquecerCartoesDaSessao()
    answer({ title: "Da outra conta" })
    await new Promise((resolve) => setTimeout(resolve, 20))
    render(<Harness url={PAGE} />)
    expect(screen.queryByText("Da outra conta")).toBeNull()
  })
})
