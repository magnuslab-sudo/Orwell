import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render } from "@testing-library/react"
import type { Profile } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { ToastProvider } from "../../components/Toast.js"
import { EditarMensagem } from "./EditarMensagem.js"
import { Timeline } from "./Timeline.js"

/**
 * The line being edited stays drawn (C-1, 1.4.20). The conversation draws only
 * its last lines: in a busy room the line left the window, and the box went
 * with what was written, without a word.
 */
afterEach(cleanup)
const noop = (): void => {}
const EU = "@eu:s"

const line = (n: number, sender = "@ana:s"): ChatMessage =>
  ({ channel: "!canal:s", seq: n, sender, payload: { t: "message", id: `m-${n}`, sentAt: n * 1000, body: `line ${n}` } }) as ChatMessage
/** `others` lines of someone else, after one of mine. */
const conversation = (others: number): ChatMessage[] => [line(1, EU), ...Array.from({ length: others }, (_, i) => line(i + 2))]

const directory = new Map<string, Profile>()
function screenOf(messages: ChatMessage[], editing: boolean): React.JSX.Element {
  return (
    <ToastProvider>
      <Timeline
        channel="!canal:s"
        messages={messages}
        pending={[]}
        onRetry={noop}
        onDiscard={noop}
        me={EU}
        nameFor={(sender) => sender}
        directory={directory}
        edicao={editing ? { id: "m-1", elemento: <EditarMensagem texto="line 1" onGuardar={noop} onClose={noop} /> } : undefined}
      />
    </ToastProvider>
  )
}
const box = (): HTMLTextAreaElement | null => document.querySelector<HTMLTextAreaElement>(".message-edicao-caixa")
const drawn = (): number => document.querySelectorAll("article.message, .message[data-mensagem]").length

describe("Timeline: the edited line and the window", () => {
  it("messages arrive one by one: the same box, with what was written and the focus", () => {
    const view = render(screenOf(conversation(20), false))
    view.rerender(screenOf(conversation(20), true))
    const first = box()!
    fireEvent.change(first, { target: { value: "what I am writing" } })
    for (let others = 21; others <= 130; others++) view.rerender(screenOf(conversation(others), true))
    expect(box()).toBe(first)
    expect(first.value).toBe("what I am writing")
    expect(document.activeElement).toBe(first)
  })

  it("the edit opens on a line above the window: the window opens up to it", () => {
    Element.prototype.scrollIntoView = vi.fn()
    const view = render(screenOf(conversation(82), false))
    expect(document.querySelector('[data-mensagem="m-1"]')).toBeNull()
    view.rerender(screenOf(conversation(82), true))
    expect(box()).not.toBeNull()
    expect(document.activeElement).toBe(box())
  })

  it("with the edit closed, the window slides again on the next arrival", () => {
    const view = render(screenOf(conversation(82), true))
    expect(drawn()).toBe(83)
    view.rerender(screenOf(conversation(82), false))
    expect(drawn()).toBe(83)
    view.rerender(screenOf(conversation(83), false))
    expect(drawn()).toBeLessThan(83)
  })
})
