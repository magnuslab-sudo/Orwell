import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import type { Profile } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { strings } from "../../strings.js"
import { ToastProvider } from "../../components/Toast.js"
import { Timeline } from "../chat/Timeline.js"

afterEach(cleanup)

/**
 * A line copied into or out of a private room that its author never signed (1.4.0)
 * says who copied it. A signed copied line says nothing more: it is the author's own.
 */
describe("copiada por", () => {
  it("uma linha sem assinatura diz quem a copiou; uma assinada não", () => {
    const nomes: Record<string, string> = { "@ana:s": "Ana", "@bruno:s": "Bruno" }
    const linhas: ChatMessage[] = [
      { channel: "!c:s", seq: -1, sender: "@bruno:s", copiadaPor: "@ana:s", payload: { t: "message", id: "m1", sentAt: 1, body: "velha sem assinatura" } },
      { channel: "!c:s", seq: -1, sender: "@bruno:s", payload: { t: "message", id: "m2", sentAt: 2, body: "velha assinada" } },
    ]
    render(
      <Timeline
        channel="!c:s"
        messages={linhas}
        pending={[]}
        onRetry={() => {}}
        onDiscard={() => {}}
        me="@carla:s"
        nameFor={(quem) => nomes[quem] ?? quem}
        directory={new Map<string, Profile>()}
      />,
      { wrapper: ToastProvider },
    )
    expect(screen.getAllByText(strings.salaPrivada.copiadaPor("Ana")).length).toBe(1)
  })
})
