import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import type { ChatMessage, SocialDraft } from "../../types.js"
import { BridgeContext } from "../../App.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { chaveDaVista } from "../../lib/vistaDoFeed.js"
import { Social } from "./Social.js"
import { moradaDeTeste } from "../../../testes/moradas.js"

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const socialMock = {
  post: vi.fn().mockResolvedValue({ ok: true }),
  edit: vi.fn().mockResolvedValue({ ok: true }),
  remove: vi.fn().mockResolvedValue({ ok: true }),
  react: vi.fn().mockResolvedValue({ ok: true }),
  comment: vi.fn().mockResolvedValue({ ok: true }),
  removeComment: vi.fn().mockResolvedValue({ ok: true }),
}
const bridge = { social: socialMock } as unknown as EnclaveBridge

const muralDe = (sender: string): string => moradaDeTeste(`mural ${sender}`, "s")

function post(id: string, sender: string, caption: string, minutos: number, extra: Partial<ChatMessage["payload"]> = {}): ChatMessage {
  return {
    channel: muralDe(sender),
    seq: 1,
    sender,
    payload: { t: "post", id, caption, postedAt: Date.now() - minutos * 60_000, ...extra },
  }
}

const NOMES: Record<string, string> = { "@ana:s": "Ana", "@rui:s": "Rui", "@me:s": "Eu" }

function Harness({ feed, messages }: { feed: ChatMessage[]; messages?: ChatMessage[] }): React.JSX.Element {
  const [draft, setDraft] = useState<SocialDraft>({ caption: "", images: [], links: [] })
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <Social
            feed={feed}
            messages={messages ?? feed}
            me="@me:s"
            connection="online"
            connectionDetail={null}
            nameFor={(sender) => NOMES[sender] ?? sender}
            directory={new Map()}
            draft={draft}
            onDraft={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>
  )
}

/** Twelve posts, newest first, alternating authors. */
const DOZE = Array.from({ length: 12 }, (_, i) => post(`p${i}`, i % 2 === 0 ? "@ana:s" : "@rui:s", `Texto ${i}`, i + 1))

describe("Social: the view switcher", () => {
  it("opens in Focus by default, with the newest post selected", () => {
    render(<Harness feed={DOZE} />)
    expect(screen.getByRole("radio", { name: strings.feed.foco }).getAttribute("aria-checked")).toBe("true")
    const foco = screen.getByRole("article", { name: /Texto 0/ })
    expect(within(foco).getByText("Texto 0")).toBeTruthy()
  })

  it("switches to List and draws every post as a card, and keeps the choice for this account", () => {
    render(<Harness feed={DOZE} />)
    fireEvent.click(screen.getByRole("radio", { name: strings.feed.lista }))
    expect(document.querySelectorAll("article.card.post").length).toBe(12)
    expect(localStorage.getItem(chaveDaVista("@me:s"))).toBe("lista")
  })

  it("opens in the view this account chose before", () => {
    localStorage.setItem(chaveDaVista("@me:s"), "lista")
    render(<Harness feed={DOZE} />)
    expect(screen.getByRole("radio", { name: strings.feed.lista }).getAttribute("aria-checked")).toBe("true")
    expect(document.querySelectorAll("article.card.post").length).toBe(12)
  })

  it("at phone width the switcher is not drawn", () => {
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({
      matches: q.includes("max-width: 840px"),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    try {
      render(<Harness feed={DOZE} />)
      expect(screen.queryByRole("radiogroup", { name: strings.feed.vistas })).toBeNull()
    } finally {
      window.matchMedia = original
    }
  })
})

describe("Social: Focus view", () => {
  it("shows the next eight posts in the filmstrip, and a click selects one", () => {
    render(<Harness feed={DOZE} />)
    const faixa = screen.getByRole("list", { name: strings.feed.proximasDosAmigos })
    const itens = within(faixa).getAllByRole("button")
    expect(itens.length).toBe(8)
    expect(itens[0]?.getAttribute("aria-label")).toBe(strings.feed.abrir("Rui", "Texto 1"))
    fireEvent.click(itens[2] as HTMLElement)
    expect(screen.getByRole("article", { name: /Texto 3/ })).toBeTruthy()
    // The strip moves along: it now starts after the selected post.
    const depois = within(screen.getByRole("list", { name: strings.feed.proximasDosAmigos })).getAllByRole("button")
    expect(depois[0]?.getAttribute("aria-label")).toBe(strings.feed.abrir("Ana", "Texto 4"))
  })

  it("when the selected post goes away, the next one is selected", () => {
    const { rerender } = render(<Harness feed={DOZE} />)
    fireEvent.click(within(screen.getByRole("list", { name: strings.feed.proximasDosAmigos })).getAllByRole("button")[2] as HTMLElement)
    const semP3 = DOZE.filter((p) => p.payload.id !== "p3")
    rerender(<Harness feed={semP3} />)
    expect(screen.getByRole("article", { name: /Texto 4/ })).toBeTruthy()
  })

  it("draws the conversation beside the post, says who sees it, and a comment goes to the post's channel", () => {
    const comentario: ChatMessage = {
      channel: muralDe("@ana:s"),
      seq: 2,
      sender: "@rui:s",
      payload: { t: "post.comment", id: "c1", target: "p0", body: "Que bonito", postedAt: Date.now() - 30_000 },
    }
    render(<Harness feed={DOZE} messages={[...DOZE, comentario]} />)
    const conversa = screen.getByRole("complementary", { name: strings.feed.conversaSobre("Ana") })
    expect(within(conversa).getByText(strings.feed.quemVeAmigos("Ana"))).toBeTruthy()
    expect(within(conversa).getByText("Que bonito")).toBeTruthy()
    const caixa = within(conversa).getByPlaceholderText(strings.feed.responderA("Ana"))
    fireEvent.change(caixa, { target: { value: "Obrigada" } })
    fireEvent.click(within(conversa).getByRole("button", { name: strings.feed.enviarComentario }))
    expect(socialMock.comment).toHaveBeenCalledWith(muralDe("@ana:s"), "p0", "Obrigada")
  })

  it("selecting a video post never starts the video", () => {
    const comVideo = post("v1", "@rui:s", "Um video", 0.5, {
      media: [{ name: "v.mp4", mediaType: "video/mp4", poster: "data:image/png;base64,iVBORw0KGgo=", duration: 12, byteLength: 1000 }],
    } as Partial<ChatMessage["payload"]>)
    render(<Harness feed={[comVideo, ...DOZE]} />)
    expect(document.querySelector("video")).toBeNull()
  })
})
