import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import type { ChatMessage, SocialDraft } from "../../types.js"
import { BridgeContext } from "../../App.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { Social } from "./Social.js"
import { moradaDeTeste } from "../../../testes/moradas.js"

afterEach(cleanup)
const original = window.matchMedia
beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: q.includes("max-width: 840px"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
})
afterAll(() => {
  window.matchMedia = original
})

const socialMock = { post: vi.fn(), edit: vi.fn(), remove: vi.fn(), react: vi.fn().mockResolvedValue({ ok: true }), comment: vi.fn().mockResolvedValue({ ok: true }), removeComment: vi.fn() }
const bridge = { social: socialMock } as unknown as EnclaveBridge
const muralDe = (s: string): string => moradaDeTeste(`mural ${s}`, "s")
const NOMES: Record<string, string> = { "@ana:s": "Ana", "@rui:s": "Rui", "@eva:s": "Eva" }

const POST: ChatMessage = { channel: muralDe("@ana:s"), seq: 1, sender: "@ana:s", payload: { t: "post", id: "p1", caption: "Pôr do sol", postedAt: Date.now() - 3_600_000 } }
const comentario = (id: string, quem: string, body: string, minutos: number): ChatMessage => ({
  channel: muralDe("@ana:s"),
  seq: 2,
  sender: quem,
  payload: { t: "post.comment", id, target: "p1", body, postedAt: Date.now() - minutos * 60_000 },
})
const COMENTARIOS = [comentario("c1", "@rui:s", "Onde foi isto?", 30), comentario("c2", "@eva:s", "Que bonito", 20), comentario("c3", "@rui:s", "Quero ir", 10)]

function Harness(): React.JSX.Element {
  const [draft, setDraft] = useState<SocialDraft>({ caption: "", images: [], links: [] })
  return (
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <Social
            feed={[POST]}
            messages={[POST, ...COMENTARIOS]}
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

describe("Social on the phone", () => {
  it("has no view switcher, and the strip starts with 'Your post', which opens the composer as a sheet", () => {
    render(<Harness />)
    expect(screen.queryByRole("radiogroup")).toBeNull()
    expect(screen.queryByRole("textbox", { name: strings.social.placeholder })).toBeNull()
    const faixa = screen.getByRole("list", { name: strings.feed.amigosRecentes })
    const primeiro = within(faixa).getAllByRole("button")[0] as HTMLElement
    expect(primeiro.textContent).toContain(strings.feed.aTuaPublicacao)
    fireEvent.click(primeiro)
    const folha = screen.getByRole("dialog")
    expect(within(folha).getByRole("textbox", { name: strings.social.placeholder })).toBeTruthy()
  })

  it("a card shows the two latest comments as chips, and the comments button opens the conversation as a sheet", () => {
    render(<Harness />)
    const cartao = screen.getByRole("article", { name: /Pôr do sol/ })
    const fichas = within(cartao).getAllByRole("listitem")
    expect(fichas.map((f) => f.textContent)).toEqual(["Eva: Que bonito", "Rui: Quero ir"])
    fireEvent.click(within(cartao).getByRole("button", { name: strings.feed.comentarios(3) }))
    const folha = screen.getByRole("dialog")
    expect(within(folha).getByRole("complementary", { name: strings.feed.conversaSobre("Ana") })).toBeTruthy()
    expect(within(folha).getByText("Onde foi isto?")).toBeTruthy()
  })

  it("Like on a card reacts to the post in the author's feed", () => {
    render(<Harness />)
    const cartao = screen.getByRole("article", { name: /Pôr do sol/ })
    fireEvent.click(within(cartao).getByRole("button", { name: strings.social.like }))
    expect(socialMock.react).toHaveBeenCalledWith(muralDe("@ana:s"), "p1", "👍", false)
  })
})
