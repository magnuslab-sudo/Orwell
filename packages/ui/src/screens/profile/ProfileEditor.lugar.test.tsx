import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { BridgeContext } from "../../App.js"
import type { EnclaveBridge, Profile } from "../../bridge.js"
import { ConfirmarProvider } from "../../hooks/useConfirmar.js"
import { strings } from "../../strings.js"
import { ProfileEditor } from "./ProfileEditor.js"

/** "@handle · place" under the name (approved profile mockup, 12/2026): the place is written here. */
afterEach(cleanup)

describe("ProfileEditor: the place", () => {
  it("has its own field, with what was there, and saves what is written", async () => {
    const inicial: Profile = { displayName: "Ana", donations: [], place: "Porto", updatedAt: 1 }
    const set = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()
    render(
      <BridgeContext.Provider value={{ profile: { set }, social: {} } as unknown as EnclaveBridge}>
        <ConfirmarProvider>
          <ProfileEditor initial={inicial} address="@ana:casa.pt" onSaved={onSaved} onClose={vi.fn()} />
        </ConfirmarProvider>
      </BridgeContext.Provider>,
    )
    const campo = screen.getByLabelText(new RegExp(strings.profileEditor.place)) as HTMLInputElement
    expect(campo.value).toBe("Porto")
    expect(campo.maxLength).toBe(64)
    expect(screen.getByText(strings.profileEditor.placeNote)).toBeTruthy()
    fireEvent.change(campo, { target: { value: "Lisboa" } })
    fireEvent.click(screen.getByRole("button", { name: strings.profileEditor.save }))
    await waitFor(() => expect(set).toHaveBeenCalled())
    expect(set.mock.calls[0]?.[0]).toMatchObject({ place: "Lisboa" })
  })
})
