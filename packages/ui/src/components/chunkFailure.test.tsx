import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { NotasDeVersao } from "../screens/chat/NotasDeVersao.js"
import { Vagas } from "../screens/chat/Vagas.js"
import { strings } from "../strings.js"
import { EmojiPicker } from "./EmojiPicker.js"

/**
 * The pieces of a screen that load on demand (R1-43). After a deploy, a tab
 * of the old version asks for a file that is gone: the screen stayed empty
 * and said nothing. Error 910 says it, and "Try again" asks once more without
 * a reload, so a message being written stays.
 */
const chunk = vi.hoisted(() => ({ gone: true }))
const load = vi.hoisted(() => <T,>(original: () => Promise<T>) => async () => {
  if (chunk.gone) throw new Error("Failed to fetch dynamically imported module")
  return original()
})
vi.mock("./emoji.js", (original) => load(original)())
vi.mock("../novidades/novidades.gen.js", (original) => load(original)())
vi.mock("../vagas/vagas.gen.js", (original) => load(original)())

beforeEach(() => {
  chunk.gone = true
  vi.resetModules()
})
afterEach(cleanup)

describe.each([
  ["the emoji picker", () => <EmojiPicker onPick={() => {}} onClose={() => {}} />, () => document.querySelector(".emoji-cell")],
  ["the release notes", () => <NotasDeVersao />, () => document.querySelector(".notas-de-versao")?.shadowRoot?.firstChild],
  ["the jobs page", () => <Vagas />, () => screen.queryAllByRole("heading")[0]],
] as [string, () => React.JSX.Element, () => unknown][])("%s", (_name, screenOf, loaded) => {
  it("says Error 910 when its file does not come, and loads on Try again", async () => {
    render(screenOf())
    expect(await screen.findByText(/910/)).toBeTruthy()
    expect(screen.getByRole("button", { name: strings.errors.reload })).toBeTruthy()
    chunk.gone = false
    fireEvent.click(screen.getByRole("button", { name: strings.common.retry }))
    await vi.waitFor(() => expect(loaded()).toBeTruthy())
    expect(screen.queryByText(/910/)).toBeNull()
  })
})
