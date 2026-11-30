import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { BRUNO, shellBench, storedMessage } from "./testes/shellBench.js"

/**
 * A-087: a live or catch-up profile carries the whole portrait inline. The UI
 * kept that data URL in its directory for the rest of the session, while the
 * vault keeps only a reference to the media store.
 */
afterEach(cleanup)

const INLINE = "data:image/png;base64,SU5MSU5FLVBPUlRSQUlU"

describe("live profiles (A-087)", () => {
  it("live profile message does not put a data URL in the directory seed", async () => {
    const sala = "!sala:casa.pt"
    const { bridge } = shellBench({ channels: [sala], history: async () => [storedMessage(1, "olá do Bruno")] })
    let mensagem: ((raw: unknown) => void) | null = null
    bridge.on.message = (handler: (raw: unknown) => void) => {
      mensagem = handler
      return () => {}
    }
    const { container } = render(<App bridge={bridge} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: strings.rail.chat }))
    expect(await screen.findByText("olá do Bruno")).toBeTruthy()
    await act(async () =>
      mensagem?.({
        channel: sala,
        sender: BRUNO,
        seq: 2,
        at: 1_700_000_000_002,
        payload: { t: "profile", displayName: "Bruno", updatedAt: 1_700_000_000_002, avatar: { inline: INLINE } },
      }),
    )
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    // The name from the profile is kept.
    expect(screen.getAllByText("Bruno").length).toBeGreaterThan(0)
    // The inline portrait is not.
    expect(container.innerHTML).not.toContain(INLINE)
  })
})
