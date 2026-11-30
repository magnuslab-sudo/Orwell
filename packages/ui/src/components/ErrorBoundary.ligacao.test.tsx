// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { EnclaveBridge } from "../bridge.js"
import { esquecerFalhas } from "../lib/falhas.js"
import { registarLigacao } from "../lib/ultimaLigacao.js"
import { strings } from "../strings.js"
import { ErrorBoundary } from "./ErrorBoundary.js"

afterEach(() => {
  cleanup()
  esquecerFalhas()
  registarLigacao(undefined)
  vi.restoreAllMocks()
})

const Broken = (): never => {
  throw new TypeError("Cannot read properties of undefined (reading 'x')")
}

describe("ErrorBoundary connection in the report", () => {
  it("outer card reports online when the bridge was online", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    registarLigacao("online")
    const enviar = vi.fn(async (_body: unknown) => {})
    const bridge = { call: { active: false, leave: async () => {} }, bugs: { plataforma: "pwa", suportado: async () => true, enviar } } as unknown as EnclaveBridge
    render(
      <ErrorBoundary bridge={bridge} boundary="outer">
        <Broken />
      </ErrorBoundary>,
    )
    fireEvent.click(await screen.findByRole("button", { name: strings.comunicarErro.botao }))
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement
    fireEvent.submit(box.closest("form")!)
    await waitFor(() => expect(enviar).toHaveBeenCalled())
    expect(JSON.stringify(enviar.mock.calls[0]![0])).toContain('"ligacao":"online"')
  })
})
