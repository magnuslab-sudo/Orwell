import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { BridgeContext } from "../../App.js"
import type { ChannelRole, EnclaveBridge, Profile } from "../../bridge.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { DenunciarSheet } from "../chat/DenunciarSheet.js"
import { ProfileEditor } from "../profile/ProfileEditor.js"
import { CategoryProperties } from "./CategoryProperties.js"
import { NewRoom } from "./NewRoom.js"
import { NovaVotacao } from "./NovaVotacao.js"

afterEach(cleanup)

/**
 * A sheet where the person wrote something does not go away by accident (L-11):
 * Escape, a click outside and "Close" ask. "Cancel" says what it does, and with
 * nothing written nobody is asked anything.
 */
const bridge = { denuncias: { preparar: () => new Promise(() => {}), enviar: vi.fn(), lista: async () => [] } } as unknown as EnclaveBridge
const show = (sheet: React.JSX.Element): void => {
  render(
    <BridgeContext.Provider value={bridge}>
      <ConfirmarProvider>{sheet}</ConfirmarProvider>
    </BridgeContext.Provider>,
  )
}
const escape = (): Promise<void> => act(async () => void fireEvent.keyDown(document, { key: "Escape" }))
const answer = async (name: string): Promise<void> => {
  const question = await screen.findByRole("alertdialog")
  fireEvent.click(within(question).getByRole("button", { name }))
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
}

const ROLES: ChannelRole[] = [{ role: "socios", name: "Sócios", powers: [] }]
const SHEETS: { name: string; sheet: (close: () => void) => React.JSX.Element; write: () => void }[] = [
  {
    name: "a new poll",
    sheet: (close) => <NovaVotacao onSubmit={async () => {}} onCancel={close} />,
    write: () => fireEvent.change(screen.getAllByRole("textbox")[0]!, { target: { value: "Onde jantamos?" } }),
  },
  {
    name: "a new room",
    sheet: (close) => <NewRoom onSubmit={async () => {}} onCancel={close} />,
    write: () => fireEvent.change(screen.getByPlaceholderText(strings.newRoom.namePlaceholder), { target: { value: "Apoio" } }),
  },
  {
    name: "who sees a category",
    sheet: (close) => <CategoryProperties categoria="Direcção" roles={ROLES} initial={[]} salas={1} onSubmit={async () => {}} onCancel={close} />,
    write: () => fireEvent.click(screen.getByLabelText(strings.categoryProperties.rolesOption)),
  },
  {
    name: "a report",
    sheet: (close) => <DenunciarSheet alvo={{ canal: "!sala:casa.pt", pessoa: "@bruno:casa.pt" }} nomeDoAlvo="Bruno" onClose={close} />,
    write: () => {
      fireEvent.click(screen.getByLabelText("Outro (nota obrigatória)"))
      fireEvent.change(screen.getByLabelText(/Nota/), { target: { value: "Vende contas." } })
    },
  },
]

describe.each(SHEETS)("$name", ({ sheet, write }) => {
  it("empty, Escape closes; written, it asks first", async () => {
    const close = vi.fn()
    show(sheet(close))
    await escape()
    expect(close).toHaveBeenCalledOnce()
    write()
    await escape()
    await answer(strings.confirmar.cancelar)
    expect(close).toHaveBeenCalledOnce()
    await escape()
    await answer(strings.confirmar.descartar)
    expect(close).toHaveBeenCalledTimes(2)
  })
})

describe('"Close" asks like Escape', () => {
  it("in the report", async () => {
    const close = vi.fn()
    show(SHEETS[3]!.sheet(close))
    SHEETS[3]!.write()
    fireEvent.click(screen.getByRole("button", { name: strings.common.close }))
    await answer(strings.confirmar.cancelar)
    expect(close).not.toHaveBeenCalled()
  })

  it("in the profile", async () => {
    const close = vi.fn()
    show(<ProfileEditor initial={{ displayName: "Ana", donations: [], updatedAt: 1 } as Profile} address="@ana:casa.pt" onSaved={vi.fn()} onClose={close} />)
    fireEvent.change(screen.getByLabelText(strings.profileEditor.name), { target: { value: "Ana Maria" } })
    fireEvent.click(screen.getByRole("button", { name: strings.common.close }))
    await answer(strings.confirmar.cancelar)
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: strings.common.close }))
    await answer(strings.confirmar.descartar)
    expect(close).toHaveBeenCalledOnce()
  })
})
