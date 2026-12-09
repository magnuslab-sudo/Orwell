import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { strings } from "../../strings.js"
import { SeletorDeVista } from "./SeletorDeVista.js"

afterEach(cleanup)

describe("SeletorDeVista: Focus, Grid, List as one radio group", () => {
  it("is a radio group with three named options, icon plus text", () => {
    render(<SeletorDeVista vista="foco" onVista={() => {}} />)
    const grupo = screen.getByRole("radiogroup", { name: strings.feed.vistas })
    const opcoes = screen.getAllByRole("radio")
    expect(grupo).toBeTruthy()
    expect(opcoes.map((o) => o.textContent)).toEqual([strings.feed.foco, strings.feed.grelha, strings.feed.lista])
    expect(screen.getByRole("radio", { name: strings.feed.foco }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByRole("radio", { name: strings.feed.lista }).getAttribute("aria-checked")).toBe("false")
  })

  it("only the chosen option is in the tab order", () => {
    render(<SeletorDeVista vista="grelha" onVista={() => {}} />)
    const tab = screen.getAllByRole("radio").map((o) => o.getAttribute("tabindex"))
    expect(tab).toEqual(["-1", "0", "-1"])
  })

  it("a click chooses", () => {
    const onVista = vi.fn()
    render(<SeletorDeVista vista="foco" onVista={onVista} />)
    fireEvent.click(screen.getByRole("radio", { name: strings.feed.lista }))
    expect(onVista).toHaveBeenCalledWith("lista")
  })

  it("arrow keys move and choose, and wrap at the ends; Home and End jump", () => {
    const onVista = vi.fn()
    render(<SeletorDeVista vista="foco" onVista={onVista} />)
    const foco = screen.getByRole("radio", { name: strings.feed.foco })
    fireEvent.keyDown(foco, { key: "ArrowRight" })
    expect(onVista).toHaveBeenLastCalledWith("grelha")
    fireEvent.keyDown(foco, { key: "ArrowLeft" })
    expect(onVista).toHaveBeenLastCalledWith("lista")
    fireEvent.keyDown(foco, { key: "End" })
    expect(onVista).toHaveBeenLastCalledWith("lista")
    fireEvent.keyDown(foco, { key: "Home" })
    expect(onVista).toHaveBeenLastCalledWith("foco")
  })
})
