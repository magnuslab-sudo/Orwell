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
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(chaveDaVista("@me:s"), "grelha")
})

const bridge = {
  social: { post: vi.fn(), edit: vi.fn(), remove: vi.fn(), react: vi.fn().mockResolvedValue({ ok: true }), comment: vi.fn(), removeComment: vi.fn() },
} as unknown as EnclaveBridge
const muralDe = (sender: string): string => moradaDeTeste(`mural ${sender}`, "s")
const NOMES: Record<string, string> = { "@ana:s": "Ana", "@rui:s": "Rui", "@eva:s": "Eva" }

function post(id: string, sender: string, caption: string, horas: number): ChatMessage {
  return { channel: muralDe(sender), seq: 1, sender, payload: { t: "post", id, caption, postedAt: Date.now() - horas * 3_600_000 } }
}
function reaccao(alvo: string, dono: string, quem: string, emoji: string): ChatMessage {
  return { channel: muralDe(dono), seq: 2, sender: quem, payload: { t: "post.reaction", id: `${alvo}-${quem}`, target: alvo, emoji, at: Date.now() } }
}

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
            nameFor={(s) => NOMES[s] ?? s}
            directory={new Map()}
            draft={draft}
            onDraft={(patch) => setDraft((c) => ({ ...c, ...patch }))}
          />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>
  )
}

const FEED = [post("a1", "@ana:s", "Primeira", 1), post("r1", "@rui:s", "Segunda", 2), post("a2", "@ana:s", "Terceira", 30), post("e1", "@eva:s", "Antiga", 200)]

describe("Social: the Grid view", () => {
  it("draws one tile per post, in feed order", () => {
    render(<Harness feed={FEED} />)
    const grelha = screen.getByRole("list", { name: strings.feed.grelha })
    const ladrilhos = within(grelha).getAllByRole("listitem")
    expect(ladrilhos.map((l) => l.getAttribute("data-ladrilho"))).toEqual(FEED.map((p) => `${p.channel}:${p.payload.id}`))
  })

  it("a text post sits among the tiles as a text tile, in the box its shape picks (mockup, 12/2026)", () => {
    const longo = post("l1", "@eva:s", "walk ".repeat(200).trim(), 3)
    render(<Harness feed={[post("a1", "@ana:s", "Primeira", 1), longo]} />)
    const caixas = [...document.querySelectorAll<HTMLElement>(".ladrilho-texto")]
    expect(caixas.map((c) => c.querySelector(".texto-ladrilho")?.getAttribute("data-forma"))).toEqual(["curta", "longa"])
    expect(Number.parseFloat(caixas[0]?.style.aspectRatio ?? "")).toBeCloseTo(1)
    expect(Number.parseFloat(caixas[1]?.style.aspectRatio ?? "")).toBeCloseTo(0.8)
  })

  it("opening a tile shows that post in Focus", () => {
    render(<Harness feed={FEED} />)
    fireEvent.click(screen.getByRole("button", { name: strings.feed.abrir("Rui", "Segunda") }))
    expect(screen.getByRole("radio", { name: strings.feed.foco }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByRole("article", { name: /Segunda/ })).toBeTruthy()
  })

  it("a tile shows the top three reactions and the total", () => {
    const reaccoes = [
      reaccao("a1", "@ana:s", "@p1:s", "❤️"),
      reaccao("a1", "@ana:s", "@p2:s", "❤️"),
      reaccao("a1", "@ana:s", "@p3:s", "😆"),
      reaccao("a1", "@ana:s", "@p4:s", "👍"),
      reaccao("a1", "@ana:s", "@p5:s", "😮"),
    ]
    render(<Harness feed={FEED} messages={[...FEED, ...reaccoes]} />)
    const resumo = screen.getAllByRole("img", { name: strings.feed.reaccoesTotal(5) })[0] as HTMLElement
    expect(resumo.querySelectorAll(".reaccao-icone").length).toBe(3)
    expect(resumo.textContent).toContain("5")
    expect(resumo.querySelector(".reaccao-icone")?.textContent).toBe("❤️")
  })

  it("the friends strip shows who posted recently, newest first, once each", () => {
    render(<Harness feed={FEED} />)
    const faixa = screen.getByRole("list", { name: strings.feed.amigosRecentes })
    const nomes = within(faixa).getAllByRole("button").map((b) => b.getAttribute("aria-label"))
    // Eva posted 200 hours ago: outside the week, not in the strip.
    expect(nomes).toEqual(["Ana", "Rui"])
  })
})
