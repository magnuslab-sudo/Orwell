import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react"
import { strings } from "../../strings.js"
import { abrirConversa, caixaDaConversa as caixa, EU, LAGAR } from "../../testes/conversaDeTeste.js"

/**
 * `/nick`, `/topic` and `/kick` wired to the community (P21, 1.4.16), through
 * the whole `App`: the core calls and the existing confirmation.
 */

afterEach(cleanup)
beforeEach(() => localStorage.clear())

function enviar(texto: string): void {
  fireEvent.change(caixa(), { target: { value: texto, selectionStart: texto.length } })
  fireEvent.keyDown(caixa(), { key: "Escape" })
  fireEvent.submit(caixa().form!)
}

describe("ChatScreen: /nick, /topic, /kick", { timeout: 60_000 }, () => {
  it("/topic keeps the name and the icon of the community", async () => {
    const setMeta = vi.fn(async () => ({ ok: true }))
    const meta = { name: "Lagar", topic: "antigo", icon: "data:image/png;base64,AAAA", iconRef: "ref-1", iconMini: "mini", updatedAt: 1 }
    await abrirConversa({ extra: { channels: { meta: () => meta, setMeta } } })
    enviar("/topic Regras novas")
    await waitFor(() => expect(setMeta).toHaveBeenCalledTimes(1))
    expect(setMeta).toHaveBeenCalledWith(LAGAR, { name: "Lagar", topic: "Regras novas", icon: meta.icon, iconRef: "ref-1" })
    await waitFor(() => expect(caixa().value).toBe(""))
  })

  it("/topic with no name of the community on this device changes nothing: it would publish the local label as the name (R1-64)", async () => {
    const setMeta = vi.fn(async () => ({ ok: true }))
    await abrirConversa({ extra: { channels: { meta: () => null, setMeta } } })
    enviar("/topic Regras novas")
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(setMeta).not.toHaveBeenCalled()
    // The text stays, to try again when the name has arrived.
    expect(caixa().value).toBe("/topic Regras novas")
  })

  it("/nick changes the nickname of this account in this community", async () => {
    const setNickname = vi.fn(async () => ({ ok: true }))
    await abrirConversa({ extra: { channels: { setNickname } } })
    enviar("/nick Capitão")
    await waitFor(() => expect(setNickname).toHaveBeenCalledWith(LAGAR, EU, "Capitão"))
  })

  it("/kick of one person opens the confirmation and expels only after it", async () => {
    const expel = vi.fn(async () => ({ ok: true }))
    await abrirConversa({ extra: { channels: { mayExpel: () => true, expel } } })
    enviar("/kick ana")
    // The existing confirmation (`ExpelModal`, an alert dialog that asks for the name written).
    const dialogo = await screen.findByRole("alertdialog")
    expect(dialogo.textContent).toContain(strings.userMenu.expelConfirm)
    expect(expel).not.toHaveBeenCalled()
    // Only the written name and the red verb expel.
    fireEvent.change(dialogo.querySelector("input") as HTMLInputElement, { target: { value: "Ana" } })
    fireEvent.click(screen.getByRole("button", { name: strings.userMenu.expelConfirm }))
    await waitFor(() => expect(expel).toHaveBeenCalledWith(LAGAR, "@ana:casa.pt"))
  })

  it("/kick without the permission shows Error 913", async () => {
    await abrirConversa({ extra: { channels: { mayExpel: () => false, expel: vi.fn() } } })
    enviar("/kick Ana")
    await waitFor(() => expect(document.querySelector(".chat-composer .field-note.warn")?.textContent).toContain("913"))
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })
})
