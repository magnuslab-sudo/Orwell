import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { strings } from "../../strings.js"
import { itensDaSala } from "../chat/menuItems.js"
import { RoomSheet } from "./RoomSheet.js"

/** The properties of a room, from its right-click menu (1.4.21). */
afterEach(cleanup)

const roles = [{ role: "mods", name: "Mods", powers: [] }] as never
const save = (): HTMLButtonElement => screen.getByRole("button", { name: strings.roomSheet.save }) as HTMLButtonElement

describe("the properties of a room", () => {
  it("sends only what changed, and nothing to save is not saved", async () => {
    const onSubmit = vi.fn(async () => {})
    render(<RoomSheet name="adega" category="Cave" categories={["Cave", "Cozinha"]} onSubmit={onSubmit} onCancel={() => {}} />)
    expect(save().disabled).toBe(true)
    const category = screen.getByLabelText(strings.newRoom.categoryLabel)
    await userEvent.clear(category)
    await userEvent.type(category, "Cozinha")
    await userEvent.click(save())
    expect(onSubmit).toHaveBeenCalledWith({ category: "Cozinha" })
  })

  it("takes the room out of its category, and refuses an empty name", async () => {
    const onSubmit = vi.fn(async () => {})
    render(<RoomSheet name="adega" category="Cave" onSubmit={onSubmit} onCancel={() => {}} />)
    await userEvent.clear(screen.getByLabelText(strings.newRoom.nameLabel))
    await userEvent.click(save())
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByText(strings.newRoom.nameRequired)).toBeTruthy()
    await userEvent.type(screen.getByLabelText(strings.newRoom.nameLabel), "cave nova")
    await userEvent.clear(screen.getByLabelText(strings.newRoom.categoryLabel))
    await userEvent.click(save())
    expect(onSubmit).toHaveBeenCalledWith({ name: "cave nova", category: "" })
  })

  it("who writes shows only when it is given, and goes with the rest", async () => {
    const onSubmit = vi.fn(async () => {})
    const { rerender } = render(<RoomSheet name="adega" category="" onSubmit={onSubmit} onCancel={() => {}} />)
    expect(screen.queryByRole("switch", { name: strings.soLeitura.label })).toBeNull()
    rerender(<RoomSheet key="b" name="adega" category="" writers={{ soLeitura: false, quemEscreve: [] }} roles={roles} onSubmit={onSubmit} onCancel={() => {}} />)
    await userEvent.click(screen.getByRole("switch", { name: strings.soLeitura.label }))
    await userEvent.click(screen.getByRole("checkbox", { name: "Mods" }))
    await userEvent.click(save())
    expect(onSubmit).toHaveBeenCalledWith({ writers: { soLeitura: true, quemEscreve: ["mods"] } })
  })
})

describe("the menu of a room", () => {
  const labels = (podeOrganizar: boolean): string[] =>
    itensDaSala({
      sala: { room: "adega", name: "adega", kind: "text" },
      podeOrganizar,
      accoes: { abrir: () => {}, propriedades: () => {}, renomear: () => {}, fechar: () => {} },
    }).map((item) => item.label)
  it("has Properties for who organizes the rooms, and not for the others", () => {
    expect(labels(true)).toEqual([strings.menu.open, strings.menu.properties, strings.menu.renameRoom, strings.menu.closeRoom])
    expect(labels(false)).toEqual([strings.menu.open])
  })
})
