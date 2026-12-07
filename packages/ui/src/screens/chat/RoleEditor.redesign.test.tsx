import type { Power } from "@enclave/protocol"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { strings } from "../../strings.js"
import { RoleEditor } from "./RoleEditor.js"

/**
 * The roles redesign (1.4.7, approved mockup): Founder locked on top and
 * Everyone fixed at the bottom, up/down buttons, drag and Alt+Up/Down, the
 * Display/Permissions/Members tabs with permission cards, changes that save on
 * their own, and on a phone a Reorder mode with up/down.
 */

const noop = (): void => {}
const tres = [
  { role: "porteiro", name: "Porteiro", powers: [] as Power[], rank: 1, position: 2 },
  { role: "chefe", name: "Chefe", powers: [] as Power[], rank: 3, position: 0 },
  { role: "guia", name: "Guia", powers: [] as Power[], rank: 2, position: 1 },
]

function editor(overrides: Partial<React.ComponentProps<typeof RoleEditor>> = {}): React.JSX.Element {
  return <RoleEditor roles={tres} onCreateRole={noop} onEditRole={noop} onDeleteRole={noop} {...overrides} />
}

const t = (): typeof strings.cargosEPermissoes => strings.cargosEPermissoes

/** A phone: the layout query matches (`useTelemovel`). */
function telemovel(): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: true, media: query, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop })),
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("roles redesign: locked rows (1.4.7)", () => {
  it("Founder is the first row and Everyone the last; neither drags nor has arrows", () => {
    render(editor({ onReorder: vi.fn() }))
    const linhas = [...document.querySelectorAll<HTMLElement>(".role-editor > ul > li")]
    const primeira = linhas[0] as HTMLElement
    const ultima = linhas[linhas.length - 1] as HTMLElement
    expect(primeira.getAttribute("data-fixa")).toBe("fundador")
    expect(within(primeira).getByText(strings.roles.founderRow)).toBeTruthy()
    expect(within(primeira).getByText(strings.roles.alwaysFirst)).toBeTruthy()
    expect(ultima.getAttribute("data-fixa")).toBe("todos")
    expect(within(ultima).getByText(t().todos)).toBeTruthy()
    expect(within(ultima).getByText(strings.roles.alwaysLast)).toBeTruthy()
    for (const fixa of [primeira, ultima]) {
      expect(fixa.getAttribute("draggable")).toBeNull()
      expect(within(fixa).queryAllByRole("button")).toHaveLength(0)
    }
  })

  it("the locked rows show for a person who cannot reorder too", () => {
    render(editor())
    expect(document.querySelector("[data-fixa='fundador']")).toBeTruthy()
    expect(document.querySelector("[data-fixa='todos']")).toBeTruthy()
  })
})

describe("roles redesign: keyboard (1.4.7)", () => {
  it("Alt+Up and Alt+Down on a role row move it, like the communities list", () => {
    const onReorder = vi.fn()
    render(editor({ onReorder }))
    const guia = screen.getByTitle(strings.roles.editTitle("Guia"))
    const linha = guia.closest("li") as HTMLElement
    expect(linha.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown")
    fireEvent.keyDown(guia, { key: "ArrowUp", altKey: true })
    expect(onReorder).toHaveBeenLastCalledWith(["guia", "chefe", "porteiro"])
    expect(screen.getByRole("status").textContent).toBe(t().posicaoNova("Guia", 1, 3))
  })

  it("an arrow key without Alt does nothing, and the admin row does not move", () => {
    const onReorder = vi.fn()
    render(editor({ onReorder }))
    fireEvent.keyDown(screen.getByTitle(strings.roles.editTitle("Guia")), { key: "ArrowUp" })
    fireEvent.keyDown(screen.getByTitle(strings.cargos.openTitle(strings.cargos.adminName)), { key: "ArrowDown", altKey: true })
    expect(onReorder).not.toHaveBeenCalled()
  })

  it("without the right to reorder, Alt+Up does nothing", () => {
    render(editor())
    const guia = screen.getByTitle(strings.roles.editTitle("Guia"))
    expect((guia.closest("li") as HTMLElement).getAttribute("aria-keyshortcuts")).toBeNull()
  })
})

describe("roles redesign: changes save on their own (1.4.7)", () => {
  it("a permission switched on in an open role saves at once, and the footer says so", async () => {
    const user = userEvent.setup()
    const onEditRole = vi.fn()
    render(editor({ onEditRole }))
    await user.click(screen.getByTitle(strings.roles.editTitle("Guia")))
    await user.click(screen.getByRole("tab", { name: strings.cargos.tabPermissions }))
    await user.click(screen.getByRole("switch", { name: strings.roles.powers.expulsar ?? "expulsar" }))
    expect(onEditRole).toHaveBeenLastCalledWith("guia", "Guia", ["expulsar"], undefined)
    expect(screen.getByText(strings.roles.autoSave, { exact: false })).toBeTruthy()
    expect(screen.queryByRole("button", { name: strings.roles.save })).toBeNull()
  })

  it("a colour saves at once; the name saves when the field loses focus", async () => {
    const user = userEvent.setup()
    const onEditRole = vi.fn()
    render(editor({ onEditRole }))
    await user.click(screen.getByTitle(strings.roles.editTitle("Guia")))
    await user.click(screen.getByTitle(strings.roles.colourTitle(strings.roles.colourNames["menta"] ?? "menta")))
    expect(onEditRole).toHaveBeenLastCalledWith("guia", "Guia", [], "menta")
    const nome = screen.getByLabelText(strings.roles.nameLabel)
    await user.clear(nome)
    await user.type(nome, "Guarda")
    expect(onEditRole).toHaveBeenCalledTimes(1)
    await user.tab()
    expect(onEditRole).toHaveBeenLastCalledWith("guia", "Guarda", [], "menta")
  })

  it("the open role says its place, counting Founder and Everyone", async () => {
    const user = userEvent.setup()
    render(editor())
    await user.click(screen.getByTitle(strings.roles.editTitle("Guia")))
    // Founder, admin, Chefe, Guia: place 4 of 6 with Porteiro and Everyone.
    expect(screen.getByText(strings.roles.positionOf(4, 6))).toBeTruthy()
  })

  it("the permissions are cards", async () => {
    const user = userEvent.setup()
    render(editor())
    await user.click(screen.getByTitle(strings.roles.editTitle("Guia")))
    await user.click(screen.getByRole("tab", { name: strings.cargos.tabPermissions }))
    const grupos = [...document.querySelectorAll(".cargos-grupo")]
    expect(grupos.length).toBeGreaterThan(0)
    expect(grupos.every((grupo) => grupo.classList.contains("cargos-cartoes"))).toBe(true)
  })
})

describe("roles redesign: phone Reorder mode (1.4.7)", () => {
  it("on a phone the arrows hide until Reorder; then up/down move a role; Done hides them again", async () => {
    telemovel()
    const user = userEvent.setup()
    const onReorder = vi.fn()
    render(editor({ onReorder }))
    expect(screen.queryByRole("button", { name: t().subir("Guia") })).toBeNull()
    const ordenar = screen.getByRole("button", { name: strings.roles.reorder })
    expect(ordenar.getAttribute("aria-pressed")).toBe("false")
    await user.click(ordenar)
    expect(screen.getByRole("button", { name: strings.roles.reorderDone }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByText(strings.roles.reorderHint)).toBeTruthy()
    // In Reorder mode a row shows only its name and arrows.
    expect(screen.queryByTitle(strings.roles.editTitle("Guia"))).toBeNull()
    await user.click(screen.getByRole("button", { name: t().subir("Guia") }))
    expect(onReorder).toHaveBeenLastCalledWith(["guia", "chefe", "porteiro"])
    await user.click(screen.getByRole("button", { name: strings.roles.reorderDone }))
    expect(screen.queryByRole("button", { name: t().subir("Guia") })).toBeNull()
    expect(screen.getByTitle(strings.roles.editTitle("Guia"))).toBeTruthy()
  })

  it("on a phone, a person who cannot reorder gets no Reorder button", () => {
    telemovel()
    render(editor())
    expect(screen.queryByRole("button", { name: strings.roles.reorder })).toBeNull()
  })

  it("on a computer there is no Reorder button: the arrows are always there", () => {
    render(editor({ onReorder: vi.fn() }))
    expect(screen.queryByRole("button", { name: strings.roles.reorder })).toBeNull()
    expect(screen.getByRole("button", { name: t().subir("Guia") })).toBeTruthy()
  })
})
