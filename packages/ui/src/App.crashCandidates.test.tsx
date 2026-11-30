import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { StoredChatMessage } from "@enclave/client-core"
import { App } from "./App.js"
import { guardChannelReads } from "./lib/guardedRead.js"
import { strings } from "./strings.js"
import { shellBench, storedMessage } from "./testes/shellBench.js"

/**
 * Release 1, the candidates of Error 901 that live in the shell: a read of the
 * core that throws (UX-6), and an entry of a sibling page with fields of the
 * wrong kind (UI-2). Either one drew the crash card, again after every reload.
 */
afterEach(cleanup)

const CHANNEL = "!lagar:casa.pt"

/** The crash card says "Error 901" in its first line. */
function crashCard(): HTMLElement | null {
  return screen.queryByText(/(Erro|Error) 901/)
}

async function openChat(): Promise<void> {
  const user = userEvent.setup()
  await screen.findByRole("button", { name: strings.rail.chat })
  await user.click(screen.getByRole("button", { name: strings.rail.chat }))
}

describe("a read of the core that throws (UX-6)", () => {
  it("gives its default through the guard, and the shell draws with no card", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const throwing = (): never => {
      throw new TypeError("Cannot read properties of null (reading 'payload')")
    }
    const { bridge } = shellBench({
      channels: [CHANNEL],
      history: async () => [storedMessage(1, "ainda aqui")],
      channelReads: {
        rooms: throwing,
        roles: throwing,
        tickets: throwing,
        nicknames: throwing,
        pins: throwing,
        mayModerate: throwing,
        permissoes: {
          todos: throwing,
          em: throwing,
          mayManageRole: throwing,
          delegacao: throwing,
          sobreposicoes: throwing,
          maySetSobreposicoes: throwing,
          setSobreposicoes: async () => ({ ok: true }),
        },
      },
    })
    bridge.channels = guardChannelReads(bridge.channels)
    render(<App bridge={bridge} />)
    await openChat()
    expect(await screen.findByText("ainda aqui")).toBeTruthy()
    expect(crashCard()).toBeNull()
  })
})

describe("a sibling page with fields of the wrong kind (UI-2)", () => {
  it("draws: mentions as a text, no attachments, and a number as the body", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    let stored: StoredChatMessage[] = [storedMessage(10, "a de agora")]
    const bench = shellBench({ channels: [CHANNEL], history: async () => structuredClone(stored) })
    render(<App bridge={bench.bridge} />)
    await openChat()
    expect(await screen.findByText("a de agora")).toBeTruthy()

    const { attachments: _none, ...withoutAttachments } = storedMessage(4, "sem anexos").payload as Record<string, unknown>
    stored = [
      storedMessage(2, "menções em texto", { mentions: "x" }),
      { ...storedMessage(3, ""), payload: { ...storedMessage(3, "").payload, body: 5 } } as unknown as StoredChatMessage,
      { ...storedMessage(4, ""), payload: withoutAttachments } as StoredChatMessage,
      storedMessage(10, "a de agora"),
    ]
    await act(async () => bench.historico([CHANNEL]))
    expect(await screen.findByText("menções em texto")).toBeTruthy()
    expect(await screen.findByText("sem anexos")).toBeTruthy()
    await waitFor(() => expect(screen.getByText("a de agora")).toBeTruthy())
    expect(crashCard()).toBeNull()
  })
})
