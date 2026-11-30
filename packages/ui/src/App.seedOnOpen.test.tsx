import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { StoredChatMessage } from "@enclave/client-core"
import { App } from "./App.js"
import { clearDiagnostics, diagnosticsSnapshot } from "./lib/diagnostics.js"
import { reportLog } from "./lib/reportLog.js"
import { strings } from "./strings.js"
import { shellBench, storedMessage } from "./testes/shellBench.js"

/**
 * R2A-2: at every start the screen copied the whole stored history of every
 * channel, twice, one channel after the other, and said "nobody has written
 * here" in the open room until the last channel was read. A channel whose read
 * threw was marked as seeded with no lines, for the whole session.
 */
afterEach(() => {
  cleanup()
  clearDiagnostics()
})

const channelsOf = (count: number): string[] => Array.from({ length: count }, (_, n) => `!canal-${n}:casa.pt`)

async function openChat(): Promise<void> {
  const user = userEvent.setup()
  await screen.findByRole("button", { name: strings.rail.chat })
  await user.click(screen.getByRole("button", { name: strings.rail.chat }))
}

describe("the start reads each channel once, with a limit (R2A-2)", () => {
  it("40 channels: 40 reads, each with a limit", async () => {
    const channels = channelsOf(40)
    const calls: { channel: string; limit: number | undefined }[] = []
    const { bridge } = shellBench({
      channels,
      history: async (channel, limit) => {
        calls.push({ channel, limit })
        return [storedMessage(1, `linha de ${channel}`)]
      },
    })
    render(<App bridge={bridge} />)
    await openChat()
    expect(await screen.findByText(`linha de ${channels[0]}`)).toBeTruthy()
    await waitFor(() => expect(new Set(calls.map((call) => call.channel)).size).toBe(40))
    // Settle: nothing else reads after the seed.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(calls).toHaveLength(40)
    for (const call of calls) expect(call.limit).toBeGreaterThan(0)
    // The open channel is read first.
    expect(calls[0]?.channel).toBe(channels[0])
  })

  it("does not say nobody has written while the open channel is still being read", async () => {
    const channels = channelsOf(3)
    let release: (() => void) | null = null
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { bridge } = shellBench({
      channels,
      history: async (channel) => {
        if (channel === channels[0]) await gate
        return [storedMessage(1, `linha de ${channel}`)]
      },
    })
    render(<App bridge={bridge} />)
    await openChat()
    await screen.findByRole("textbox")
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.queryByText(strings.chat.timelineEmpty)).toBeNull()
    await act(async () => release?.())
    expect(await screen.findByText(`linha de ${channels[0]}`)).toBeTruthy()
  })

  it("one channel with payload null leaves the others drawn", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const channels = channelsOf(3)
    const { bridge } = shellBench({
      channels,
      history: async (channel) =>
        channel === channels[1]
          ? ([{ seq: 1, sender: "@bruno:casa.pt", at: 1, payload: null }] as unknown as StoredChatMessage[])
          : [storedMessage(1, `linha de ${channel}`)],
    })
    render(<App bridge={bridge} />)
    await openChat()
    expect(await screen.findByText(`linha de ${channels[0]}`)).toBeTruthy()
    expect(screen.queryByText(/(Erro|Error) 901/)).toBeNull()
  })

  it("a channel whose read fails is not marked as read: one log line, and the next list reads it again", async () => {
    const channels = channelsOf(2)
    let failing = true
    const reads: string[] = []
    const bench = shellBench({
      channels,
      history: async (channel) => {
        reads.push(channel)
        if (channel === channels[1] && failing) throw new TypeError("Cannot read properties of null (reading 't')")
        return [storedMessage(1, `linha de ${channel}`)]
      },
    })
    render(<App bridge={bench.bridge} />)
    await openChat()
    expect(await screen.findByText(`linha de ${channels[0]}`)).toBeTruthy()
    await waitFor(() => expect(reportLog(diagnosticsSnapshot()).join("\n")).toContain("seed-failed 1 TypeError"))
    const before = reads.filter((channel) => channel === channels[1]).length
    failing = false
    await act(async () => bench.channelList([...channels, "!outro:casa.pt"]))
    await waitFor(() => expect(reads.filter((channel) => channel === channels[1]).length).toBe(before + 1))
  })
})
