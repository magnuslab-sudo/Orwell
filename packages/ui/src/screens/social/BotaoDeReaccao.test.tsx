import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { strings } from "../../strings.js"
import { BotaoDeReaccao, REACCOES } from "./BotaoDeReaccao.js"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("BotaoDeReaccao: tap is Like, a long press or hover opens the seven", () => {
  it("the set is the fixed seven, in order: Like, Love, Care, Haha, Wow, Sad, Angry", () => {
    expect(REACCOES.map((r) => r.emoji)).toEqual(["👍", "❤️", "🤗", "😆", "😮", "😢", "😡"])
  })

  it("a tap gives Like; with a reaction already, a tap takes it back (the same emoji again)", () => {
    const onEscolher = vi.fn()
    const { rerender } = render(<BotaoDeReaccao minha={null} total={0} onEscolher={onEscolher} />)
    fireEvent.click(screen.getByRole("button", { name: strings.social.like }))
    expect(onEscolher).toHaveBeenLastCalledWith("👍")
    rerender(<BotaoDeReaccao minha="❤️" total={1} onEscolher={onEscolher} />)
    const botao = screen.getByRole("button", { name: strings.feed.retirarReaccao(strings.feed.reaccoes.love) })
    expect(botao.getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(botao)
    expect(onEscolher).toHaveBeenLastCalledWith("❤️")
  })

  it("a long press opens the set, and the click that ends it is not a Like", () => {
    vi.useFakeTimers()
    const onEscolher = vi.fn()
    render(<BotaoDeReaccao minha={null} total={0} onEscolher={onEscolher} />)
    const botao = screen.getByRole("button", { name: strings.social.like })
    fireEvent.pointerDown(botao, { pointerType: "touch" })
    act(() => vi.advanceTimersByTime(600))
    fireEvent.pointerUp(botao, { pointerType: "touch" })
    fireEvent.click(botao)
    expect(onEscolher).not.toHaveBeenCalled()
    const conjunto = screen.getByRole("toolbar", { name: strings.feed.maisReaccoes })
    fireEvent.click(within(conjunto).getByRole("button", { name: strings.feed.reaccoes.wow }))
    expect(onEscolher).toHaveBeenCalledWith("😮")
    expect(screen.queryByRole("toolbar", { name: strings.feed.maisReaccoes })).toBeNull()
  })

  it("hover opens the set after a moment; the keyboard has its own button for it", () => {
    vi.useFakeTimers()
    render(<BotaoDeReaccao minha={null} total={3} onEscolher={() => {}} />)
    fireEvent.mouseEnter(screen.getByRole("button", { name: strings.social.like }))
    act(() => vi.advanceTimersByTime(600))
    expect(screen.getByRole("toolbar", { name: strings.feed.maisReaccoes })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole("toolbar"), { key: "Escape" })
    expect(screen.queryByRole("toolbar")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: strings.feed.maisReaccoes }))
    expect(within(screen.getByRole("toolbar")).getAllByRole("button").length).toBe(7)
  })
})
