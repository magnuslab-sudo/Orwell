import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Profiler } from "react"
import { App } from "./App.js"
import { strings } from "./strings.js"
import { shellBench, storedMessage } from "./testes/shellBench.js"

/**
 * A-132: an epoch in any channel bumps one global tick. The member reads that
 * follow gave new arrays with the same content, and an empty properties list
 * was set again as a new `[]`, so each epoch cost an extra Shell render.
 */
afterEach(cleanup)

const settle = async (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 60)))

describe("epochs in another channel (A-132)", () => {
  it("an epoch in another channel does not re-render Shell", async () => {
    const channels = ["!sala:casa.pt", "!outra:casa.pt"]
    const { bridge } = shellBench({ channels, history: async (channel) => [storedMessage(1, `linha de ${channel}`)] })
    let epoca: ((raw: unknown) => void) | null = null
    bridge.on.epoch = (handler: (raw: unknown) => void) => {
      epoca = handler
      return () => {}
    }
    let commits = 0
    render(
      <Profiler id="app" onRender={() => commits++}>
        <App bridge={bridge} />
      </Profiler>,
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: strings.rail.chat }))
    expect(await screen.findByText(`linha de ${channels[0]}`)).toBeTruthy()
    await settle()
    const antes = commits
    await act(async () => epoca?.({ channel: channels[1] }))
    await settle()
    // Before the fix: 3 commits (the tick, then the member reads it started).
    expect(commits - antes).toBe(0)
  })
})
