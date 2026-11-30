import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { Emitter } from "@enclave/client-core"
import { ErrorBoundary } from "../components/ErrorBoundary.js"
import { strings } from "../strings.js"
import { clearDiagnostics, diagnosticsSnapshot } from "./diagnostics.js"
import { aoFalharUmOuvinte, eErroDeCicloDoReact, esquecerFalhas } from "./falhas.js"

/** React error 185 inside a core event listener (P-09): the emitter catches it, so the host must show it. */
afterEach(() => {
  cleanup()
  clearDiagnostics()
  esquecerFalhas()
})

const esperar = () => act(() => new Promise<void>((r) => setTimeout(r, 5)))

describe("a core event listener that throws", () => {
  it("recognises React error 185, minified or not", () => {
    expect(eErroDeCicloDoReact(new Error("Minified React error #185; visit https://react.dev/errors/185"))).toBe(true)
    expect(eErroDeCicloDoReact(new Error("Maximum update depth exceeded. This can happen when…"))).toBe(true)
    expect(eErroDeCicloDoReact(new Error("Minified React error #418"))).toBe(false)
  })

  it("React error 185 in a listener shows the crash card (Error 901) and writes the log with the event", async () => {
    const emissor = new Emitter<{ messages: number }>()
    emissor.onListenerError = aoFalharUmOuvinte
    emissor.on("messages", () => {
      throw new Error("Minified React error #185; visit https://react.dev/errors/185")
    })
    render(
      <ErrorBoundary boundary="outer">
        <ErrorBoundary boundary="inner">
          <p>conversa</p>
        </ErrorBoundary>
      </ErrorBoundary>,
    )
    emissor.emit("messages", 1)
    await esperar()

    expect(screen.getByText(strings.errors.crashTitle)).toBeTruthy()
    expect(screen.queryByText("conversa")).toBeNull()
    const linhas = diagnosticsSnapshot()
    expect(linhas.some((l) => l.code === "listener-error" && l.detail?.includes("event=messages"))).toBe(true)
    expect(linhas.some((l) => l.code === "screen-crash")).toBe(true)
  })

  it("any other throw is only logged: the screen stays", async () => {
    const emissor = new Emitter<{ status: number }>()
    emissor.onListenerError = aoFalharUmOuvinte
    emissor.on("status", () => {
      throw new TypeError("x is undefined")
    })
    render(
      <ErrorBoundary boundary="inner">
        <p>conversa</p>
      </ErrorBoundary>,
    )
    emissor.emit("status", 1)
    await esperar()

    expect(screen.getByText("conversa")).toBeTruthy()
    expect(diagnosticsSnapshot().some((l) => l.code === "listener-error" && l.detail?.includes("event=status"))).toBe(true)
  })
})
