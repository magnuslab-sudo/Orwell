import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { StoredChatMessage } from "@enclave/client-core"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { BRUNO, shellBench, storedMessage } from "./testes/shellBench.js"

/**
 * The second seed read still has a limit (A-089). When that capped read came
 * back full, the vault may hold more: "load older" must stay, even when the
 * read did not fill a page of lines.
 */
afterEach(cleanup)

const CANAL = "!lagar:casa.pt"

/** A vault of `total` entries: a line every `cada` entries, reactions between them. */
function cofre(total: number, cada: number): StoredChatMessage[] {
  return Array.from({ length: total }, (_, n) => {
    const seq = n + 1
    if (seq % cada === 0) return storedMessage(seq, `olá ${seq}`)
    return {
      seq,
      sender: BRUNO,
      at: 1_700_000_000_000 + seq,
      payload: { t: "reaction", target: `mensagem-${cada}`, emoji: "👍", remove: false },
    } as unknown as StoredChatMessage
  })
}

describe("the capped second seed read (N4)", () => {
  it("keeps 'load older' when the capped read came back full", async () => {
    const tudo = cofre(20_000, 1_000)
    const limites: (number | undefined)[] = []
    const { bridge } = shellBench({
      channels: [CANAL],
      history: async (_channel, limit) => {
        limites.push(limit)
        return limit === undefined ? tudo : tudo.slice(-limit)
      },
    })
    render(<App bridge={bridge} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: strings.rail.chat }))
    expect(await screen.findByText("olá 20000")).toBeTruthy()
    await waitFor(() => expect(limites).toHaveLength(2))
    // Both reads have a limit, and the second came back full.
    expect(limites.every((limite) => typeof limite === "number" && limite > 0)).toBe(true)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.queryByRole("button", { name: strings.chat.loadOlder })).toBeTruthy()
  })

  it("hides 'load older' when the vault holds no more than the capped read brought", async () => {
    const tudo = cofre(450, 100)
    const { bridge } = shellBench({
      channels: [CANAL],
      history: async (_channel, limit) => (limit === undefined ? tudo : tudo.slice(-limit)),
    })
    render(<App bridge={bridge} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: strings.rail.chat }))
    expect(await screen.findByText("olá 400")).toBeTruthy()
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.queryByRole("button", { name: strings.chat.loadOlder })).toBeNull()
  })
})
