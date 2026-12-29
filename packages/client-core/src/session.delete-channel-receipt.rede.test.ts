import { Session } from "@enclave/client-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * H-4: "Delete community" waits for the server's receipt.
 *
 * Before, the founder's device dropped the keys and the history as soon as the
 * frame entered an open socket. When the server never got it, the community
 * went on for everybody, with no founder left to delete it.
 */

vi.setConfig({ testTimeout: 90_000 })

let server: ServidorDeTeste
const open: { session: Session }[] = []
const sendOnSocket = WebSocket.prototype.send
const confirmMs = Session.CONFIRM_MS
const OriginalWebSocket = globalThis.WebSocket
/** Ana's socket (the first one opened) hears nothing. */
let deaf = false

beforeEach(async () => {
  server = await levantarServidor()
  let first: WebSocket | null = null
  globalThis.WebSocket = class extends OriginalWebSocket {
    override addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void {
      first ??= this
      if (type !== "message" || typeof listener !== "function" || first !== this) return super.addEventListener(type, listener, options)
      super.addEventListener(type, (event) => (deaf ? undefined : listener.call(this, event)), options)
    }
  } as typeof WebSocket
  Session.CONFIRM_MS = 1_000
}, 30_000)
afterEach(async () => {
  deaf = false
  OriginalWebSocket.prototype.send = sendOnSocket
  globalThis.WebSocket = OriginalWebSocket
  Session.CONFIRM_MS = confirmMs
  for (const { session } of open.splice(0)) session.disconnect()
  await server.fechar()
})

async function community(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; channel: string }> {
  const accounts = await contasDeTeste(server, ["ana", "bruno"], { salaComum: false })
  open.push(...accounts)
  const [ana, bruno] = accounts as [ContaDeTeste, ContaDeTeste]
  return { ana, bruno, channel: await canalComTodos(server, ana, [bruno]) }
}

/** The sends are lost on the way from now on. */
const loseSends = (): void => {
  OriginalWebSocket.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
    if (typeof data === "string" && data.includes('"t":"channel.send"')) return
    sendOnSocket.call(this, data)
  }
}

describe("deleting a community waits for the server (H-4)", () => {
  it("the frame is lost: an error, the channel stays, and the next try deletes it for everybody", async () => {
    const { ana, bruno, channel } = await community()
    loseSends()
    await expect(ana.session.deleteChannel(channel)).rejects.toThrow("the server did not confirm the send")
    expect(ana.session.channels).toContain(channel)
    OriginalWebSocket.prototype.send = sendOnSocket
    ana.session.disconnect()
    await ana.session.connect()
    // The lost frame does not go out later by itself: the person was told it failed.
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    expect(bruno.session.channels).toContain(channel)

    await ana.session.deleteChannel(channel)
    expect(ana.session.channels).not.toContain(channel)
    await ate(() => !bruno.session.channels.includes(channel), "Bruno drops the channel", 45_000)
  })

  it("the server has it and the receipt is lost: an error, then the next connection ends the channel here too", async () => {
    const { ana, bruno, channel } = await community()
    deaf = true
    await expect(ana.session.deleteChannel(channel)).rejects.toThrow("the server did not confirm the send")
    expect(ana.session.channels).toContain(channel)
    await ate(() => !bruno.session.channels.includes(channel), "Bruno drops the channel", 45_000)

    // The app closes and opens again.
    ana.session.disconnect()
    deaf = false
    const again = await recarregar(ana)
    open.push(again)
    again.session.loadIdentity()
    await again.session.connect()
    await ate(() => !again.session.channels.includes(channel), "the channel goes from this device", 45_000)
    await ate(() => Object.keys(again.vault.contents.livroPorConfirmar ?? {}).length === 0, "nothing is left to finish", 45_000)
  })

  it("the app closes between the receipt and the drop: the next start finishes it", async () => {
    const { ana, channel } = await community()
    const forget = vi.spyOn(ana.session, "forgetChannel").mockRejectedValue(new Error("closed"))
    await expect(ana.session.deleteChannel(channel)).rejects.toThrow("closed")
    forget.mockRestore()
    ana.session.disconnect()
    const again = await recarregar(ana)
    open.push(again)
    again.session.loadIdentity()
    await again.session.connect()
    await ate(() => !again.session.channels.includes(channel), "the channel goes from this device", 45_000)
  })
})
