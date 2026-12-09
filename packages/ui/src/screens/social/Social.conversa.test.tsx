import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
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
const react = vi.fn().mockResolvedValue({ ok: true })
const comment = vi.fn().mockResolvedValue({ ok: true })
beforeEach(() => {
  react.mockClear()
  comment.mockClear()
  localStorage.setItem(chaveDaVista("@me:s"), "foco")
})
const bridge = { social: { post: vi.fn(), edit: vi.fn(), remove: vi.fn(), react, comment, removeComment: vi.fn() } } as unknown as EnclaveBridge
const mural = moradaDeTeste("mural @ana:s", "s")
const NOMES: Record<string, string> = { "@ana:s": "Ana", "@rui:s": "Rui", "@eva:s": "Eva", "@me:s": "Eu" }

const POST: ChatMessage = { channel: mural, seq: 1, sender: "@ana:s", payload: { t: "post", id: "p1", caption: "Chuva", postedAt: Date.now() - 3_600_000 } }
const c = (id: string, quem: string, body: string, min: number, parent?: string): ChatMessage => ({
  channel: mural,
  seq: 2,
  sender: quem,
  payload: { t: "post.comment", id, target: "p1", body, postedAt: Date.now() - min * 60_000, ...(parent ? { parent } : {}) },
})
const r = (alvo: string, quem: string, emoji: string): ChatMessage => ({
  channel: mural,
  seq: 3,
  sender: quem,
  payload: { t: "post.reaction", id: `${alvo}${quem}${emoji}`, target: alvo, emoji, at: Date.now() - 1000 },
})

function Harness({ messages }: { messages: ChatMessage[] }): React.JSX.Element {
  const [draft, setDraft] = useState<SocialDraft>({ caption: "", images: [], links: [] })
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <Social
            feed={[POST]}
            messages={messages}
            me="@me:s"
            connection="online"
            connectionDetail={null}
            nameFor={(s) => NOMES[s] ?? s}
            directory={new Map()}
            draft={draft}
            onDraft={(p) => setDraft((d) => ({ ...d, ...p }))}
          />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>
  )
}

const conversa = (): HTMLElement => screen.getByRole("complementary", { name: strings.feed.conversaSobre("Ana") })

describe("The conversation: threads and reactions", () => {
  it("replies hang under their comment, once indented; a reply to a reply says who it answers", () => {
    render(<Harness messages={[POST, c("c1", "@rui:s", "Onde?", 30), c("c2", "@eva:s", "Porto", 20, "c1"), c("c3", "@rui:s", "Obrigado", 10, "c2"), c("c4", "@eva:s", "Bonito", 5)]} />)
    const topo = within(conversa()).getAllByRole("listitem").filter((li) => li.parentElement?.classList.contains("conversa-lista"))
    expect(topo.map((li) => li.querySelector(".comment-text")?.textContent)).toEqual(["Onde?", "Bonito"])
    const respostas = within(topo[0] as HTMLElement).getByRole("list", { name: strings.feed.respostas })
    expect(within(respostas).getAllByRole("listitem").map((li) => li.querySelector(".comment-text")?.textContent)).toEqual(["Porto", "Obrigado"])
    expect(within(respostas).getByText(strings.feed.emRespostaA("Eva"))).toBeTruthy()
  })

  it("Reply targets a comment: the box says so, and the comment goes with `parent`", async () => {
    render(<Harness messages={[POST, c("c1", "@rui:s", "Onde?", 30)]} />)
    fireEvent.click(within(conversa()).getByRole("button", { name: strings.feed.responder }))
    expect(within(conversa()).getByText(strings.feed.aResponderA("Rui"))).toBeTruthy()
    const caixa = within(conversa()).getByPlaceholderText(strings.feed.responderA("Rui"))
    fireEvent.change(caixa, { target: { value: "No Porto" } })
    await act(async () => {
      fireEvent.click(within(conversa()).getByRole("button", { name: strings.feed.enviarComentario }))
      await Promise.resolve()
    })
    expect(comment).toHaveBeenCalledWith(mural, "p1", "No Porto", { parent: "c1" })
    // Cancel goes back to the post.
    fireEvent.click(within(conversa()).getByRole("button", { name: strings.feed.responder }))
    fireEvent.click(within(conversa()).getByRole("button", { name: strings.feed.cancelarResposta }))
    expect(within(conversa()).getByPlaceholderText(strings.feed.responderA("Ana"))).toBeTruthy()
  })

  it("a comment shows its reaction chips and can be reacted to; the reaction goes to the comment id", async () => {
    render(<Harness messages={[POST, c("c1", "@rui:s", "Onde?", 30), r("c1", "@ana:s", "❤️"), r("c1", "@eva:s", "❤️")]} />)
    const item = within(conversa()).getAllByRole("listitem")[0] as HTMLElement
    expect(within(item).getByRole("img", { name: strings.feed.reaccoesTotal(2) })).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(item).getByRole("button", { name: strings.social.like }))
      await Promise.resolve()
    })
    expect(react).toHaveBeenCalledWith(mural, "c1", "👍", false)
  })

  it("switching from Like to Love takes the Like back first, so older clients drop the thumb", async () => {
    render(<Harness messages={[POST, r("p1", "@me:s", "👍")]} />)
    const artigo = screen.getByRole("article", { name: /Chuva/ })
    fireEvent.click(within(artigo).getByRole("button", { name: strings.feed.maisReaccoes }))
    await act(async () => {
      fireEvent.click(within(screen.getByRole("toolbar", { name: strings.feed.maisReaccoes })).getByRole("button", { name: strings.feed.reaccoes.love }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(react.mock.calls).toEqual([
      [mural, "p1", "👍", true],
      [mural, "p1", "❤️", false],
    ])
  })

  it("no thumbs-down button anywhere in the feed", () => {
    render(<Harness messages={[POST]} />)
    expect(screen.queryByRole("button", { name: strings.social.dislike })).toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: strings.feed.lista }))
    expect(screen.queryByRole("button", { name: strings.social.dislike })).toBeNull()
  })
})
