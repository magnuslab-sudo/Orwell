// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { EnclaveBridge } from "../bridge.js"
import { esquecerFalhas } from "../lib/falhas.js"
import { strings } from "../strings.js"
import { ErrorBoundary } from "./ErrorBoundary.js"

afterEach(() => {
  cleanup()
  esquecerFalhas()
  vi.restoreAllMocks()
})

const Broken = (): never => {
  throw new TypeError("Cannot read properties of undefined (reading 'x')")
}

function host(call: { active: boolean; leave: () => Promise<void> }): EnclaveBridge {
  return { call, bugs: { plataforma: "pwa", suportado: async () => true, enviar: async () => {} } } as unknown as EnclaveBridge
}

describe("ErrorBoundary", () => {
  it("a crash during a call leaves the call", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const leave = vi.fn(async () => {})
    render(
      <ErrorBoundary bridge={host({ active: true, leave })} boundary="outer">
        <Broken />
      </ErrorBoundary>,
    )
    await waitFor(() => expect(leave).toHaveBeenCalledTimes(1))
    expect(screen.getByText(strings.errors.crashCallEnded)).toBeTruthy()
  })

  it("a crash with no call does not touch the call, and a rejected leave does not throw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const leave = vi.fn(async () => {})
    render(
      <ErrorBoundary bridge={host({ active: false, leave })} boundary="outer">
        <Broken />
      </ErrorBoundary>,
    )
    expect(screen.getByText(strings.errors.crashTitle)).toBeTruthy()
    expect(leave).not.toHaveBeenCalled()
    expect(screen.queryByText(strings.errors.crashCallEnded)).toBeNull()
    cleanup()
    const falha = vi.fn(async () => {
      throw new Error("gone")
    })
    render(
      <ErrorBoundary bridge={host({ active: true, leave: falha })} boundary="outer">
        <Broken />
      </ErrorBoundary>,
    )
    await waitFor(() => expect(falha).toHaveBeenCalled())
    expect(screen.getByText(strings.errors.crashTitle)).toBeTruthy()
  })
})
