import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, waitFor } from "@testing-library/react"
import { App } from "./App.js"
import { shellBench, storedMessage } from "./testes/shellBench.js"
import { moradaDeTeste } from "../testes/moradas.js"

/**
 * A-089: a wall has posts, not chat lines. The seed counted only `message`,
 * so a wall never filled its page and was read again with no limit: the whole
 * state book (up to thousands of posts, comments and likes) went into React state.
 */
afterEach(cleanup)

describe("the seed of a wall (A-089)", () => {
  it("a wall channel seeds with a limited history call", async () => {
    const mural = moradaDeTeste("mural bruno", "casa.pt")
    const calls: { channel: string; limit: number | undefined }[] = []
    const { bridge } = shellBench({
      channels: ["!sala:casa.pt", mural],
      history: async (channel, limit) => {
        calls.push({ channel, limit })
        if (channel !== mural) return [storedMessage(1, "linha")]
        const total = limit ?? 3000
        return Array.from({ length: total }, (_, n) => storedMessage(n + 1, `post ${n}`, { t: "post", id: `post-${n}` }))
      },
    })
    render(<App bridge={bridge} />)
    await waitFor(() => expect(calls.some((call) => call.channel === mural)).toBe(true))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 80)))
    const doMural = calls.filter((call) => call.channel === mural)
    expect(doMural.length).toBeGreaterThan(0)
    for (const call of doMural) expect(call.limit).toBeGreaterThan(0)
  })
})
