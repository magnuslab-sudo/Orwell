import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ConnectionState, DefinicoesDoPush, EnclaveBridge } from "../bridge.js"
import { readPrefs, writePrefs } from "../hooks/usePrefs.js"
import { registerSystemNoticeHost } from "../lib/notifications.js"
import { strings } from "../strings.js"
import { ToastProvider } from "./Toast.js"
import { PropostaDeAvisos } from "./PropostaDeAvisos.js"

/**
 * iOS push (1.4.10), proposal (a): after sign-in the app offers notifications.
 *
 * Production had no push subscription at all: the switch was off by default,
 * hidden in Settings, and nothing offered it. Now a card offers it once per
 * device, with a button: the tap is the gesture iOS needs to ask for the
 * permission. On an iPhone in Safari (not the Home Screen app) the card is a
 * short Home Screen guide instead, because iOS sends web push only there.
 */

type Estado = Awaited<ReturnType<NonNullable<EnclaveBridge["push"]>["estado"]>>

function ponteDoPush(estado: Estado = "pronto") {
  return {
    estado: vi.fn(async () => estado),
    ligar: vi.fn(async (_definicoes: DefinicoesDoPush) => ({ ok: true as const })),
    renovar: vi.fn(async (_definicoes: DefinicoesDoPush) => ({ ok: true })),
    desligar: vi.fn(async () => ({ ok: true as const })),
    fecharAvisos: vi.fn(async () => {}),
  }
}

let permissao: NotificationPermission = "default"
const pedir = vi.fn(async () => permissao)

beforeEach(() => {
  localStorage.clear()
  permissao = "default"
  pedir.mockReset()
  pedir.mockImplementation(async () => {
    permissao = "granted"
    return permissao
  })
  const falsa = Object.defineProperties(function Notification() {}, {
    permission: { get: () => permissao },
    requestPermission: { value: pedir },
  })
  vi.stubGlobal("Notification", falsa)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function montar(push: ReturnType<typeof ponteDoPush> | undefined, connection: ConnectionState = "online") {
  const bridge = (push ? { push } : {}) as Pick<EnclaveBridge, "push">
  return render(
    <ToastProvider>
      <PropostaDeAvisos bridge={bridge} connection={connection} />
    </ToastProvider>,
  )
}

const botaoLigar = () => screen.queryByRole("button", { name: strings.propostaDeAvisos.ligar })
const titulo = () => screen.queryByText(strings.propostaDeAvisos.titulo)
const tituloIos = () => screen.queryByText(strings.propostaDeAvisos.iosTitulo)

/** Let the `estado()` promise settle before saying the card is not there. */
const assentar = () => new Promise((r) => setTimeout(r, 20))

describe("the card after sign-in", () => {
  it("in a browser that can subscribe, offers to turn notifications on", async () => {
    montar(ponteDoPush())
    await waitFor(() => expect(titulo()).not.toBeNull())
    expect(screen.getByText(strings.propostaDeAvisos.texto)).toBeTruthy()
    expect(botaoLigar()).not.toBeNull()
  })

  it("Turn on asks for the permission inside the tap, then subscribes, and the card goes", async () => {
    const user = userEvent.setup()
    const push = ponteDoPush()
    montar(push)
    await waitFor(() => expect(botaoLigar()).not.toBeNull())
    await user.click(botaoLigar() as HTMLElement)
    await waitFor(() => expect(readPrefs().pushFechada).toBe(true))
    expect(pedir).toHaveBeenCalledTimes(1)
    expect(push.ligar).toHaveBeenCalledTimes(1)
    // "Turn on notifications" turns on both: the notices on screen and the ones with the app closed.
    expect(readPrefs().notifications).toBe(true)
    await waitFor(() => expect(titulo()).toBeNull())
  })

  it("the person says no to the permission: Error 791 on screen, the preference stays off, the card goes", async () => {
    const user = userEvent.setup()
    pedir.mockImplementation(async () => {
      permissao = "denied"
      return permissao
    })
    const push = ponteDoPush()
    montar(push)
    await waitFor(() => expect(botaoLigar()).not.toBeNull())
    await user.click(botaoLigar() as HTMLElement)
    await waitFor(() => expect(screen.getByText(/791/)).toBeTruthy())
    expect(push.ligar).not.toHaveBeenCalled()
    expect(readPrefs().pushFechada).toBe(false)
    await waitFor(() => expect(titulo()).toBeNull())
  })

  it("Not now closes it for good on this device", async () => {
    const user = userEvent.setup()
    montar(ponteDoPush())
    await waitFor(() => expect(titulo()).not.toBeNull())
    await user.click(screen.getByRole("button", { name: strings.propostaDeAvisos.agoraNao }))
    await waitFor(() => expect(titulo()).toBeNull())
    expect(readPrefs().propostaDeAvisosFechada).toBe(true)
    cleanup()
    montar(ponteDoPush())
    await assentar()
    expect(titulo()).toBeNull()
  })

  it("on an iPhone in Safari, a Home Screen guide instead, with no button that asks for anything", async () => {
    const user = userEvent.setup()
    vi.stubGlobal("Notification", undefined)
    montar(ponteDoPush("ios-fora-do-ecra"))
    await waitFor(() => expect(tituloIos()).not.toBeNull())
    expect(screen.getByText(strings.propostaDeAvisos.iosTexto)).toBeTruthy()
    expect(screen.getByText(strings.propostaDeAvisos.iosConta)).toBeTruthy()
    expect(botaoLigar()).toBeNull()
    await user.click(screen.getByRole("button", { name: strings.propostaDeAvisos.entendido }))
    await waitFor(() => expect(tituloIos()).toBeNull())
    expect(readPrefs().propostaDeAvisosFechada).toBe(true)
  })

  it("already on: no card", async () => {
    writePrefs({ ...readPrefs(), pushFechada: true })
    permissao = "granted"
    montar(ponteDoPush())
    await assentar()
    expect(titulo()).toBeNull()
  })

  it("permission blocked: no card (Settings says where to unblock it)", async () => {
    permissao = "denied"
    montar(ponteDoPush())
    await assentar()
    expect(titulo()).toBeNull()
  })

  it.each<Estado>(["sem-servidor", "sem-browser"])("with %s: no card", async (estado) => {
    const push = ponteDoPush(estado)
    montar(push)
    await waitFor(() => expect(push.estado).toHaveBeenCalled())
    await assentar()
    expect(titulo()).toBeNull()
    expect(tituloIos()).toBeNull()
  })

  it("before the connection is up: no card, and the state is not even asked", async () => {
    const push = ponteDoPush()
    montar(push, "connecting")
    await assentar()
    expect(titulo()).toBeNull()
    expect(push.estado).not.toHaveBeenCalled()
  })

  it("the desktop app (it keeps its socket in the tray): no card", async () => {
    registerSystemNoticeHost({ show: () => {} } as never)
    try {
      montar(ponteDoPush())
      await assentar()
      expect(titulo()).toBeNull()
    } finally {
      registerSystemNoticeHost(null)
    }
  })

  it("a bridge without push (an old host): no card", async () => {
    montar(undefined)
    await assentar()
    expect(titulo()).toBeNull()
  })
})
