import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render as baseRender, screen } from "@testing-library/react"
import type { Profile } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { strings } from "../../strings.js"
import { ToastProvider } from "../../components/Toast.js"
import { Timeline } from "./Timeline.js"

/**
 * P-06: a recorded gap (events this device could not read and will not get
 * again by itself) shows one marker in the conversation, at its place, and
 * goes away when the gap heals.
 */

const render = (ui: React.ReactElement): ReturnType<typeof baseRender> => baseRender(ui, { wrapper: ToastProvider })

afterEach(cleanup)

const noop = (): void => {}

function mensagem(seq: number, body: string): ChatMessage {
  return { channel: "!sala:s", seq, sender: "@abc:s", payload: { t: "message", id: `id-${seq}`, sentAt: seq, body } }
}

function timeline(overrides: Partial<React.ComponentProps<typeof Timeline>>): React.JSX.Element {
  return (
    <Timeline
      channel="!sala:s"
      messages={[]}
      pending={[]}
      onRetry={noop}
      onDiscard={noop}
      me={null}
      nameFor={(sender) => sender}
      directory={new Map<string, Profile>()}
      {...overrides}
    />
  )
}

/** The text of the line before and after each gap marker, in screen order. */
function vizinhosDasLacunas(): { antes: string | null; depois: string | null }[] {
  const linhas = [...document.querySelectorAll("article.message, .timeline-lacuna")]
  const corpo = (el: Element | undefined): string | null => (el ? (el.querySelector(".message-body, p")?.textContent ?? el.textContent) : null)
  return linhas
    .map((el, i) => ({ el, i }))
    .filter(({ el }) => el.classList.contains("timeline-lacuna"))
    .map(({ i }) => ({ antes: corpo(linhas[i - 1]), depois: corpo(linhas[i + 1]) }))
}

describe("the gap marker (P-06)", () => {
  const conversa = [mensagem(1, "um"), mensagem(4, "quatro"), mensagem(7, "sete")]

  it("a channel with a gap shows one marker, where the lost events were", () => {
    render(timeline({ messages: conversa, lacunas: [2, 3] }))
    const marcas = document.querySelectorAll(".timeline-lacuna")
    expect(marcas).toHaveLength(1)
    expect(marcas[0]?.textContent).toBe(strings.sincronia.lacuna)
    expect(marcas[0]?.getAttribute("role")).toBe("note")
    expect(vizinhosDasLacunas()).toEqual([{ antes: expect.stringContaining("um"), depois: expect.stringContaining("quatro") }])
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("1.3.42: the note offers Try again, which asks the members again", () => {
    const tentar = vi.fn()
    render(timeline({ messages: conversa, lacunas: [2, 3], onTentarLacunas: tentar }))
    const botao = screen.getByRole("button", { name: strings.common.retry })
    botao.click()
    expect(tentar).toHaveBeenCalledTimes(1)
  })

  it("gaps in two places show two markers", () => {
    render(timeline({ messages: conversa, lacunas: [2, 5] }))
    expect(vizinhosDasLacunas()).toEqual([
      { antes: expect.stringContaining("um"), depois: expect.stringContaining("quatro") },
      { antes: expect.stringContaining("quatro"), depois: expect.stringContaining("sete") },
    ])
  })

  it("a gap after the last message goes at the end", () => {
    render(timeline({ messages: conversa, lacunas: [9] }))
    expect(vizinhosDasLacunas()).toEqual([{ antes: expect.stringContaining("sete"), depois: null }])
  })

  it("a gap above older messages not yet loaded is not drawn at the top", () => {
    render(timeline({ messages: conversa, lacunas: [0], canLoadOlder: true }))
    expect(document.querySelectorAll(".timeline-lacuna")).toHaveLength(0)
  })

  it("a healed gap removes the marker", () => {
    const { rerender } = render(timeline({ messages: conversa, lacunas: [2] }))
    expect(document.querySelectorAll(".timeline-lacuna")).toHaveLength(1)
    rerender(timeline({ messages: conversa }))
    expect(document.querySelectorAll(".timeline-lacuna")).toHaveLength(0)
  })
})
