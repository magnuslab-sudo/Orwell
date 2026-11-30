import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useEffect, useState } from "react"
import type { EnclaveBridge } from "../bridge.js"
import { forgetCrashSignal } from "../lib/crashSignal.js"
import { codigoDoErro } from "../lib/codigosDeErro.js"
import { forgetReloads, onReloadLoop, pageControl, reloadPage } from "../lib/reloadPage.js"
import { strings, translateError } from "../strings.js"
import { ReloadLoopCard } from "./ReloadLoopCard.js"

/** A host like `main.tsx`: the loop card takes the root when an automatic reload is stopped. */
function Host(): React.JSX.Element {
  const [loop, setLoop] = useState<string | null>(null)
  useEffect(() => onReloadLoop(setLoop), [])
  return loop ? <ReloadLoopCard reason={loop} /> : <p>app</p>
}

describe("the loop card", () => {
  let reload: ReturnType<typeof vi.fn>
  const original = pageControl.reload
  beforeEach(() => {
    forgetCrashSignal()
    forgetReloads()
    reload = vi.fn()
    pageControl.reload = reload as unknown as () => void
  })
  afterEach(() => {
    cleanup()
    pageControl.reload = original
    forgetCrashSignal()
    forgetReloads()
  })

  it("has its own new code, 145, after 144 (storage blocked)", () => {
    expect(codigoDoErro("the app reloaded too many times")).toBe(145)
    expect(codigoDoErro("this browser blocks storage")).toBe(144)
    expect(translateError("the app reloaded too many times")).toContain("145")
  })

  it("the fourth automatic reload in two minutes shows the card instead; its Reload button still reloads", () => {
    render(<Host />)
    const t = Date.now()
    act(() => {
      for (let i = 0; i < 4; i++) reloadPage("outro-dono", t + i)
    })
    expect(reload).toHaveBeenCalledTimes(3)
    expect(screen.getByRole("heading", { name: strings.errors.reloadLoopTitle })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: strings.errors.reload }))
    expect(reload).toHaveBeenCalledTimes(4)
  })

  it("Report a bug comes with a bridge whose server takes reports, prefilled with the stopped reason only", async () => {
    const bridge = { bugs: { plataforma: "web", suportado: async () => true, enviar: vi.fn() } } as unknown as EnclaveBridge
    render(<ReloadLoopCard bridge={bridge} connection="online" reason="outro-dono" />)
    const botao = await screen.findByRole("button", { name: strings.comunicarErro.botao })
    fireEvent.click(botao)
    const caixa = (await screen.findAllByRole("textbox"))[0] as HTMLTextAreaElement
    expect(caixa.value).toBe("reload-loop outro-dono")
  })

  it("without a bridge (the start-up loop) there is no report button", () => {
    render(<ReloadLoopCard />)
    expect(screen.queryByRole("button", { name: strings.comunicarErro.botao })).toBeNull()
  })
})
