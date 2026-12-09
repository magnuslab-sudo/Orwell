import { afterEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BridgeContext } from "../../App.js"
import type { EnclaveBridge } from "../../bridge.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { NO_ENGAGEMENT } from "./engagement.js"
import { FeedLista, JANELA_DO_FEED, VIRTUAL_A_PARTIR } from "./FeedLista.js"
import type { AccoesDoFeed, FonteDoFeed } from "./fonteDoFeed.js"

/** The virtual window of a long List (slice H): a long feed draws a few screens, not every card. */
afterEach(cleanup)

const posts: ChatMessage[] = Array.from({ length: 150 }, (_, i) => ({
  channel: "!mural:s",
  seq: i + 1,
  sender: "@ana:s",
  payload: { t: "post", id: `p${i}`, caption: `Publicação ${i}`, postedAt: 1_000_000 - i },
}))
const fonte = { tipo: "amigos", posts, engagement: new Map(), apuramentos: new Map(), me: "@me:s", nameFor: (s: string) => s, directory: new Map() } as unknown as FonteDoFeed
const accoes = { vote: () => {}, reagir: () => {}, comment: () => {}, deleteComment: () => {}, votar: () => {}, onPostMenu: () => {}, onOpenImage: () => {}, activeTag: null, onTagClick: () => {} } as unknown as AccoesDoFeed
void NO_ENGAGEMENT

function montar(): void {
  render(
    <BridgeContext.Provider value={{ social: {} } as unknown as EnclaveBridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <div className="feed">
            <FeedLista fonte={fonte} accoes={accoes} />
          </div>
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>,
  )
}

describe("FeedLista: the virtual window", () => {
  it(`up to ${VIRTUAL_A_PARTIR} loaded posts, every card is drawn, with no spacer`, () => {
    montar()
    expect(document.querySelectorAll("article.card.post")).toHaveLength(JANELA_DO_FEED)
    expect(document.querySelector(".janela-espaco")).toBeNull()
  })

  it("past the threshold, only the cards near the screen are drawn, and a spacer keeps the height", () => {
    montar()
    fireEvent.click(screen.getByRole("button", { name: strings.social.olderPosts }))
    fireEvent.click(screen.getByRole("button", { name: strings.social.olderPosts }))
    const cartoes = document.querySelectorAll("article.card.post")
    expect(cartoes.length).toBeGreaterThan(0)
    expect(cartoes.length).toBeLessThan(15)
    // The first card is still the newest post: reading order is kept.
    expect(cartoes[0]?.textContent).toContain("Publicação 0")
    const [cima, baixo] = [...document.querySelectorAll<HTMLElement>(".janela-espaco")]
    expect(Number.parseFloat(cima?.style.height ?? "")).toBe(0)
    expect(Number.parseFloat(baixo?.style.height ?? "")).toBeGreaterThan(30 * 500)
  })
})
