import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { StoredChatMessage } from "@enclave/client-core"
import { App, juntarPaginaDoIrmao, toChatMessage } from "./App.js"
import { strings } from "./strings.js"
import { shellBench, storedMessage } from "./testes/shellBench.js"
import type { ChatMessage } from "./types.js"

/**
 * R2A-1: each page of history from a sibling device made the screen read the
 * whole stored channel again and put all of it in memory, with no bound. Now
 * the events of one channel are joined (one read per 250 ms), the read has a
 * limit, and memory stays inside the bound of the channel.
 */
afterEach(cleanup)

const CHANNEL = "!lagar:casa.pt"
const BOUND = 400

const vault = (count: number): StoredChatMessage[] => Array.from({ length: count }, (_, n) => storedMessage(n + 1, `linha ${n + 1}`))
const inMemory = (list: ChatMessage[]): number => list.filter((message) => message.channel === CHANNEL).length

describe("juntarPaginaDoIrmao", () => {
  it("keeps the channel inside its bound when the vault holds 5 000 entries", () => {
    const stored = vault(5_000).map((entry) => toChatMessage(CHANNEL, entry))
    // Memory holds the newest 100, as after a seed.
    let memory = stored.slice(-100)
    for (let event = 0; event < 50; event++) memory = juntarPaginaDoIrmao(memory, CHANNEL, stored.slice(-BOUND), BOUND)?.lista ?? memory
    expect(inMemory(memory)).toBeLessThanOrEqual(BOUND)
    // A full page was there, so nothing older came in: "load older" reaches it.
    expect(Math.min(...memory.map((message) => message.seq))).toBe(4_901)
  })

  it("puts a page into an empty channel up to one page, and swaps the media of a known line", () => {
    const stored = vault(300).map((entry) => toChatMessage(CHANNEL, entry))
    const filled = juntarPaginaDoIrmao([], CHANNEL, stored, BOUND)?.lista
    expect(inMemory(filled ?? [])).toBe(100)
    const withImage = { ...stored[299]!, payload: { ...stored[299]!.payload, attachments: [{ name: "a.png", ref: "sha-a" }] } } as ChatMessage
    const swapped = juntarPaginaDoIrmao(filled ?? [], CHANNEL, [...stored.slice(0, 299), withImage], BOUND)?.lista
    expect(swapped?.find((message) => message.seq === 300)?.payload.attachments).toEqual([{ name: "a.png", ref: "sha-a" }])
    // The same page again changes nothing.
    expect(juntarPaginaDoIrmao(swapped ?? [], CHANNEL, [...stored.slice(0, 299), withImage], BOUND)).toBeNull()
  })
})

describe("the shell on a stream of sibling pages", () => {
  it("50 events on 5 000 entries: a few reads, each with a limit", async () => {
    const stored = vault(5_000)
    const calls: (number | undefined)[] = []
    const bench = shellBench({
      channels: [CHANNEL],
      history: async (_channel, limit) => {
        calls.push(limit)
        return structuredClone(limit === undefined ? stored : stored.slice(-limit))
      },
    })
    render(<App bridge={bench.bridge} />)
    const user = userEvent.setup()
    await screen.findByRole("button", { name: strings.rail.chat })
    await user.click(screen.getByRole("button", { name: strings.rail.chat }))
    expect(await screen.findByText("linha 5000")).toBeTruthy()
    const seedReads = calls.length
    await act(async () => {
      for (let event = 0; event < 50; event++) bench.historico([CHANNEL])
    })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)))
    const pageReads = calls.slice(seedReads)
    expect(pageReads.length).toBeGreaterThan(0)
    expect(pageReads.length).toBeLessThanOrEqual(2)
    for (const limit of pageReads) expect(limit).toBeGreaterThan(0)
  })
})
