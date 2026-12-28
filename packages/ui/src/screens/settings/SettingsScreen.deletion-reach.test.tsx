import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { BridgeContext } from "../../App.js"
import type { EnclaveBridge } from "../../bridge.js"
import { ToastProvider } from "../../components/Toast.js"
import { strings } from "../../strings.js"
import { SettingsScreen } from "./SettingsScreen.js"

/**
 * "Erase the account from this device" says what it reaches (M-3).
 *
 * It erased the account on every device, and the sheet spoke of this one only.
 */
vi.mock("../../lib/reloadPage.js", () => ({ reloadPage: vi.fn() }))
afterEach(cleanup)

/** A function: the language is read in each test, never when the module loads. */
const settings = (): typeof strings.settings => strings.settings
const device = (deviceKey: string, esteAparelho: boolean) => ({ deviceKey, addedAt: 1, esteAparelho })

function open(devices: unknown[] | null, status: { temChaveDeConta: boolean; servidorRevoga: boolean } = { temChaveDeConta: true, servidorRevoga: true }, bots?: unknown[]) {
  const destroy = vi.fn(async () => ({ ok: true }))
  const bridge = {
    vault: { destroy, status: async () => ({ protection: "os" }) },
    pairing: { devices: async () => devices, status: async () => ({ ...status, servidorSuporta: true }), on: () => () => {} },
    ...(bots ? { localBots: { list: async () => bots } } : {}),
  } as unknown as EnclaveBridge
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
          seccao="aparelhos"
        />
      </ToastProvider>
    </BridgeContext.Provider>,
  )
  return { destroy, user: userEvent.setup() }
}

describe("what erasing the account reaches (M-3)", () => {
  it("with more devices: this one only, and the rest is a separate choice", async () => {
    const { destroy, user } = open([device("a", true), device("b", false)])
    await screen.findByRole("button", { name: settings().destroyEverywhereAction })
    await user.click(screen.getByRole("button", { name: settings().destroyAction }))
    const sheet = screen.getByRole("alertdialog", { name: settings().destroyOneTitle })
    expect(sheet.textContent).toContain(settings().destroyOneBody)
    expect(sheet.textContent).not.toContain(settings().destroySteps)
    expect(sheet.textContent).not.toContain(settings().destroyOneListed)
    await user.type(screen.getByLabelText(settings().destroyConfirmLabel), settings().destroyConfirmWord)
    await user.click(screen.getByRole("button", { name: settings().destroyOneConfirm }))
    await waitFor(() => expect(destroy).toHaveBeenCalledWith("device"))
  })

  it("everywhere: its own sheet and its own request", async () => {
    const { destroy, user } = open([device("a", true), device("b", false)])
    await user.click(await screen.findByRole("button", { name: settings().destroyEverywhereAction }))
    expect(screen.getByRole("alertdialog", { name: settings().destroyEverywhereTitle }).textContent).toContain(settings().destroyEverywhereDetail)
    await user.type(screen.getByLabelText(settings().destroyConfirmLabel), settings().destroyConfirmWord)
    await user.click(screen.getByRole("button", { name: settings().destroyEverywhereConfirm }))
    await waitFor(() => expect(destroy).toHaveBeenCalledWith("everywhere"))
  })

  it("without the account key: it says this device stays on the list, and offers no erase everywhere", async () => {
    const { user } = open([device("a", true), device("b", false)], { temChaveDeConta: false, servidorRevoga: true })
    await screen.findByText(settings().destroyOneBody)
    expect(screen.queryByRole("button", { name: settings().destroyEverywhereAction })).toBeNull()
    await user.click(screen.getByRole("button", { name: settings().destroyAction }))
    expect(screen.getByRole("alertdialog").textContent).toContain(settings().destroyOneListed)
  })

  it("the only device: the account is gone, as before", async () => {
    const { user } = open([device("a", true)])
    await screen.findByText(settings().destroyBody)
    await user.click(screen.getByRole("button", { name: settings().destroyAction }))
    expect(screen.getByRole("alertdialog", { name: settings().destroyTitle }).textContent).toContain(settings().destroySteps)
  })

  it("with bots on this device: it says they leave too, and says nothing without them", async () => {
    const one = open([device("a", true), device("b", false)], undefined, [{ id: "music" }])
    await one.user.click(await screen.findByRole("button", { name: settings().destroyAction }))
    expect(await screen.findByText(settings().destroyBots)).toBeTruthy()
    cleanup()
    const none = open([device("a", true), device("b", false)], undefined, [])
    await none.user.click(await screen.findByRole("button", { name: settings().destroyAction }))
    await Promise.resolve()
    expect(screen.queryByText(settings().destroyBots)).toBeNull()
  })

  it("the list did not come: it claims neither", async () => {
    const { user } = open(null)
    await user.click(screen.getByRole("button", { name: settings().destroyAction }))
    expect(screen.getByRole("alertdialog", { name: settings().destroyOneTitle }).textContent).toContain(settings().destroyUnknownDetail)
  })
})
