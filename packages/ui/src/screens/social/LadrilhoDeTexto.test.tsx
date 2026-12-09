import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import type { ChatMessage } from "../../types.js"
import { strings } from "../../strings.js"
import { LadrilhoDeTexto } from "./LadrilhoDeTexto.js"

/** The four text tiles of the approved profile mockup (12/2026, board "Text posts"). */
afterEach(cleanup)

const post = (payload: Partial<ChatMessage["payload"]>): ChatMessage => ({
  channel: "!m:s",
  seq: 1,
  sender: "@ana:s",
  payload: { t: "post", id: "p", postedAt: 1, ...payload },
})
const tile = (): HTMLElement => document.querySelector(".texto-ladrilho") as HTMLElement

describe("LadrilhoDeTexto", () => {
  it("short: the accent quote mark and the words, in the post's own formatting", () => {
    const rich = { v: 1, blocks: [{ k: "p", runs: [{ t: "Small choices, " }, { t: "big changes.", m: ["i"], c: "teal" }] }] }
    render(<LadrilhoDeTexto post={post({ caption: "Small choices, *big changes.*", rich })} meta="6 h ago" />)
    expect(tile().dataset.forma).toBe("curta")
    expect(tile().classList.contains("chao-teal")).toBe(true)
    expect(tile().querySelector(".tl-aspas")?.getAttribute("aria-hidden")).toBe("true")
    expect(tile().querySelector("em .tinta-teal, .tinta-teal em")).toBeTruthy()
    expect(tile().textContent).toContain("6 h ago")
  })

  it('a note: the "Note" label, the heading once, then the body', () => {
    const rich = { v: 1, blocks: [{ k: "title", runs: [{ t: "Why I left" }] }, { k: "p", runs: [{ t: "One evening of quiet." }] }] }
    render(<LadrilhoDeTexto post={post({ caption: "Why I left\nOne evening of quiet.", rich })} />)
    expect(tile().dataset.forma).toBe("nota")
    expect(tile().querySelector(".tl-rotulo")?.textContent).toBe(strings.feed.notaRotulo)
    expect(tile().querySelector(".tl-titulo")?.textContent).toBe("Why I left")
    expect(tile().textContent?.match(/Why I left/g)).toHaveLength(1)
  })

  it('long: the start of the text and "Read more · N min"; the words are the only thing cut', () => {
    render(<LadrilhoDeTexto post={post({ caption: "walk ".repeat(500).trim() })} />)
    expect(tile().dataset.forma).toBe("longa")
    expect(tile().querySelector(".tl-ler-mais")?.textContent).toBe(strings.feed.lerMais(3))
    expect(tile().querySelector(".tl-desvanecer")).toBeTruthy()
  })

  it("plain: no quote mark and no label", () => {
    render(<LadrilhoDeTexto post={post({ caption: "Anyone up for a film night on Friday?" })} />)
    expect(tile().dataset.forma).toBe("simples")
    expect(tile().querySelector(".tl-aspas, .tl-rotulo")).toBeNull()
  })

  it("a link in a tile is text: the tile opens the post, the post follows the link", () => {
    const rich = { v: 1, blocks: [{ k: "p", runs: [{ t: "see this", a: "https://exemplo.pt" }] }] }
    render(<LadrilhoDeTexto post={post({ caption: "see this (https://exemplo.pt)", rich })} />)
    expect(tile().querySelector("a")).toBeNull()
  })

  it("hidden from screen readers when the host names the tile on its own button", () => {
    render(<LadrilhoDeTexto post={post({ caption: "Hello." })} escondido />)
    expect(tile().getAttribute("aria-hidden")).toBe("true")
  })
})
