import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { EnclaveBridge } from "../../bridge.js"
import type { ChatMessage } from "../../types.js"
import { BridgeContext } from "../../App.js"
import { ToastProvider } from "../../components/Toast.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { chaveDaVista } from "../../lib/vistaDoFeed.js"
import { SalaDeFeed } from "./SalaDeFeed.js"

afterEach(cleanup)
beforeEach(() => localStorage.setItem(chaveDaVista("@me:s"), "lista"))

const CANAL = "!comunidade:s"
const postNaSala = vi.fn().mockResolvedValue("novo")
const accaoNaSalaDeFeed = vi.fn().mockResolvedValue(undefined)
const bridge = {
  social: { react: vi.fn().mockResolvedValue({ ok: true }), comment: vi.fn().mockResolvedValue({ ok: true }), removeComment: vi.fn() },
  channels: { postNaSala, accaoNaSalaDeFeed },
} as unknown as EnclaveBridge

let seq = 0
const post = (id: string, room: string, caption: string, min: number): ChatMessage => ({
  channel: CANAL,
  seq: ++seq,
  sender: "@ana:s",
  payload: { t: "post", id, room, caption, postedAt: Date.now() - min * 60_000 },
})
const accao = (quem: string, alvo: string, extra: Record<string, unknown>): ChatMessage => ({
  channel: CANAL,
  seq: ++seq,
  sender: quem,
  payload: { t: "post.reaction", id: `a${seq}`, target: alvo, emoji: "", at: seq, ...extra } as ChatMessage["payload"],
})

const pode = (quem: string, poder: "fixar" | "moderar"): boolean => quem === "@mod:s" || (poder === "fixar" && quem === "@me:s-staff")

function montar(messages: ChatMessage[], me = "@me:s"): void {
  render(
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <ConfirmarProvider>
          <SalaDeFeed channel={CANAL} room="mural" nome="Mural" messages={messages} me={me} nameFor={(s) => s} directory={new Map()} pode={pode} podePublicar />
        </ConfirmarProvider>
      </ToastProvider>
    </BridgeContext.Provider>,
  )
}

const titulos = (): string[] => [...document.querySelectorAll("article.card.post .post-caption")].map((p) => p.textContent ?? "")

describe("SalaDeFeed: the feed views with a community room as their source", () => {
  it("shows only this room's posts, a pin from staff on top", () => {
    montar([post("a", "mural", "Primeira", 30), post("b", "mural", "Segunda", 20), post("x", "geral", "Noutra sala", 10), accao("@mod:s", "a", { pin: { pinned: true } })])
    expect(titulos()).toEqual(["Primeira", "Segunda"])
  })

  it("fails closed: a member's pin or hide changes nothing", () => {
    montar([post("a", "mural", "Primeira", 30), post("b", "mural", "Segunda", 20), accao("@ana:s", "a", { pin: { pinned: true } }), accao("@ana:s", "b", { mod: { action: "hide" } })])
    expect(titulos()).toEqual(["Segunda", "Primeira"])
  })

  it("a post hidden by staff leaves the room for members", () => {
    montar([post("a", "mural", "Primeira", 30), post("b", "mural", "Segunda", 20), accao("@mod:s", "b", { mod: { action: "hide" } })])
    expect(titulos()).toEqual(["Primeira"])
  })

  it("locked comments: the conversation has no box to write in", () => {
    localStorage.setItem(chaveDaVista("@me:s"), "foco")
    montar([post("a", "mural", "Primeira", 30), accao("@mod:s", "a", { mod: { action: "lock-comments" } })])
    const conversa = screen.getByRole("complementary")
    expect(within(conversa).queryByRole("textbox")).toBeNull()
    expect(within(conversa).getByText(strings.feed.quemVeSala)).toBeTruthy()
  })

  it("a post is published into the room", async () => {
    montar([])
    const caixa = screen.getByRole("textbox", { name: strings.feed.escreverNaSala("Mural") })
    for (const letra of "Olá") fireEvent(caixa, new InputEvent("beforeinput", { inputType: "insertText", data: letra, bubbles: true, cancelable: true }))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: strings.social.publish }))
      await Promise.resolve()
    })
    expect(postNaSala).toHaveBeenCalledWith(CANAL, "mural", "Olá", [], {})
  })

  it("staff sees Pin, Hide and Lock in the post menu; a member only Copy", async () => {
    montar([post("a", "mural", "Primeira", 30)], "@mod:s")
    fireEvent.click(screen.getByRole("button", { name: strings.social.postMenu }))
    fireEvent.click(screen.getByRole("menuitem", { name: strings.feed.fixar }))
    expect(accaoNaSalaDeFeed).toHaveBeenCalledWith(CANAL, "mural", "a", { pin: { pinned: true } })
    cleanup()
    montar([post("a", "mural", "Primeira", 30)], "@me:s")
    fireEvent.click(screen.getByRole("button", { name: strings.social.postMenu }))
    expect(screen.queryByRole("menuitem", { name: strings.feed.fixar })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: strings.feed.esconder })).toBeNull()
    expect(screen.getByRole("menuitem", { name: strings.chat.copyText })).toBeTruthy()
  })
})
