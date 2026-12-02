import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { strings } from "../../strings.js"
import { AppDesactualizada } from "./AppDesactualizada.js"

afterEach(cleanup)

/**
 * The update screen of an app below the server's minimum version (1.4.0 launch):
 * the installed app has one button to the downloads page; the web app, one to reload.
 * Both say the account and the messages stay on the device.
 */
describe("AppDesactualizada", () => {
  it("installed app: says it is out of date, that nothing is lost, and has one button to the downloads page", () => {
    const abrir = vi.fn()
    render(<AppDesactualizada web={false} onAbrir={abrir} />)
    expect(screen.getByRole("heading", { name: strings.appDesactualizada.titulo })).toBeTruthy()
    expect(screen.getByRole("status").textContent).toBe(strings.appDesactualizada.texto)
    expect(screen.getByText(strings.appDesactualizada.dadosFicam)).toBeTruthy()
    const botoes = screen.getAllByRole("button")
    expect(botoes).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: strings.appDesactualizada.descarregar }))
    expect(abrir).toHaveBeenCalledTimes(1)
  })

  it("web app: one button that reloads", () => {
    const abrir = vi.fn()
    render(<AppDesactualizada web={true} onAbrir={abrir} />)
    expect(screen.getByRole("status").textContent).toBe(strings.appDesactualizada.textoWeb)
    fireEvent.click(screen.getByRole("button", { name: strings.appDesactualizada.recarregar }))
    expect(abrir).toHaveBeenCalledTimes(1)
  })
})
