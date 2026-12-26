import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import type { Profile } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { ToastProvider } from "../../components/Toast.js"
import { Timeline } from "./Timeline.js"

/**
 * An edited message draws its paragraphs exactly like a new one (26/12/2026).
 *
 * What the other members and the other devices see: the fold gives the line
 * the edited body (`dobras.paragrafos.test.ts`), and the line draws it with the
 * same paragraph as a message that was never edited, line breaks and markdown
 * included. Only the edited mark is added, on its own line.
 */
afterEach(cleanup)
const noop = (): void => {}
const TEXTO = "**Ordem do dia**\n\nprimeiro ponto\nsegundo ponto"

const desenhar = (payload: ChatMessage["payload"]): HTMLElement => {
  const { container } = render(
    <ToastProvider>
      <Timeline
        channel="!canal:s"
        messages={[{ channel: "!canal:s", seq: 1, sender: "@ana:s", payload }]}
        pending={[]}
        onRetry={noop}
        onDiscard={noop}
        me="@eu:s"
        nameFor={(sender) => sender}
        directory={new Map<string, Profile>()}
      />
    </ToastProvider>,
  )
  return container
}

describe("an edited message keeps its paragraphs", () => {
  it("the paragraph of an edited message is the paragraph of a new one", () => {
    const nova = desenhar({ t: "message", id: "m-1", sentAt: 1000, body: TEXTO })
    const paragrafoNovo = nova.querySelector(".message-body p")?.innerHTML
    cleanup()
    const editada = desenhar({ t: "message", id: "m-1", sentAt: 1000, body: TEXTO, editedAt: 2000 })
    const paragrafo = editada.querySelector(".message-body p")
    expect(paragrafo?.innerHTML).toBe(paragrafoNovo)
    expect(paragrafo?.textContent).toBe("Ordem do dia\n\nprimeiro ponto\nsegundo ponto")
    expect(paragrafo?.querySelector("strong")?.textContent).toBe("Ordem do dia")
    expect(editada.querySelector(".message-editada")).not.toBeNull()
  })
})
