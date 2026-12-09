import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BridgeContext } from "../../App.js"
import type { EnclaveBridge } from "../../bridge.js"
import { ToastProvider } from "../../components/Toast.js"
import { PREFS_KEY, readPrefs } from "../../hooks/usePrefs.js"
import { strings } from "../../strings.js"
import { SettingsScreen } from "./SettingsScreen.js"

/**
 * The theme card of Settings (1.4.11): Dark, Light and System, and one line to
 * the Marketplace, where the other themes are. Aurora moved there.
 */

const bridge = { temChaveDeConta: async () => false } as unknown as EnclaveBridge

beforeEach(() => localStorage.clear())
afterEach(cleanup)

function renderSettings(onMaisTemas?: () => void): void {
  render(
    <BridgeContext.Provider value={bridge}>
      <ToastProvider>
        <SettingsScreen
          address="@me:casa.pt"
          connection="online"
          connectionDetail={null}
          onLock={() => {}}
          micMuted={false}
          soundOff={false}
          onToggleMic={() => {}}
          onToggleSound={() => {}}
          seccao="conta"
          {...(onMaisTemas ? { onMaisTemas } : {})}
        />
      </ToastProvider>
    </BridgeContext.Provider>,
  )
}

function cartaoDoTema(): HTMLElement {
  return screen.getByRole("heading", { name: strings.settings.tema }).closest("section") as HTMLElement
}

describe("the theme card of Settings", () => {
  it("offers Dark, Light and System, and no Aurora", () => {
    renderSettings(() => {})
    const chips = [...cartaoDoTema().querySelectorAll(".chip")].map((c) => c.textContent)
    expect(chips).toEqual([strings.settings.temas.escuro, strings.settings.temas.claro, strings.settings.temas.sistema])
  })

  it('"More themes in the Marketplace" opens the Marketplace', () => {
    const onMaisTemas = vi.fn()
    renderSettings(onMaisTemas)
    fireEvent.click(screen.getByRole("button", { name: strings.settings.maisTemas }))
    expect(onMaisTemas).toHaveBeenCalledTimes(1)
  })

  it("someone on Aurora keeps it: opening Settings changes nothing, and no chip says otherwise", () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ tema: "aurora", chosen: true }))
    expect(readPrefs().tema).toBe("aurora")
    renderSettings(() => {})
    expect(readPrefs().tema).toBe("aurora")
    expect(cartaoDoTema().querySelectorAll('.chip[aria-pressed="true"]')).toHaveLength(0)
  })
})
