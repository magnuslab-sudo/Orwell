import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CrashSignalSetting } from "./CrashSignalSetting.js"
import { crashSignalOn, forgetCrashSignal } from "../../lib/crashSignal.js"
import { strings } from "../../strings.js"

afterEach(() => {
  cleanup()
  forgetCrashSignal()
})

describe("the crash signal setting", () => {
  it("is on by default and says no signal was sent", () => {
    render(<CrashSignalSetting />)
    expect(screen.getByRole("switch", { name: strings.crashSignal.interruptor }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByText(strings.crashSignal.nenhum)).toBeTruthy()
  })

  it("shows the last signal sent, word for word", () => {
    const text = 'auto-signal 1\n{"signal":1,"version":"1.3.29","source":"unclean-exit","phase":"seed","visible":true,"counters":{}}'
    localStorage.setItem("orwell.crashSignal.last", JSON.stringify({ at: 1_800_000_000_000, text }))
    render(<CrashSignalSetting />)
    expect(document.querySelector("pre")?.textContent).toBe(text)
  })

  it("switches it off, and back on", async () => {
    render(<CrashSignalSetting />)
    const toggle = screen.getByRole("switch", { name: strings.crashSignal.interruptor })
    await userEvent.click(toggle)
    expect(crashSignalOn()).toBe(false)
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    await userEvent.click(toggle)
    expect(crashSignalOn()).toBe(true)
  })
})
