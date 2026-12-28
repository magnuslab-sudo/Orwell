import { caixaDoAnfitriao } from "@enclave/client-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { dobrarConversa } from "./dobras.js"

/**
 * The outbox of deletes, edits and reactions against a real server (1.4.20):
 *  - A-2: in the public room an act made with no connection waits, as it does
 *    everywhere else. Before, it was an error and the act was gone;
 *  - A-3 and A-10: an act that waited on the phone does not undo what the same
 *    account did later on the computer.
 */

vi.setConfig({ testTimeout: 120_000 })

let server: ServidorDeTeste
const open: ContaDeTeste[] = []
const sendOnSocket = WebSocket.prototype.send

beforeEach(async () => {
  server = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } })
}, 30_000)
afterEach(async () => {
  WebSocket.prototype.send = sendOnSocket
  desligarContas(open.splice(0))
  await server.fechar()
})

/** What the account reads for this message, edits applied: its text, or `null` when it is deleted or absent. */
const textOf = (account: ContaDeTeste, channel: string, id: string): string | null => {
  const line = dobrarConversa(stored(account, channel) as never[]).find((m) => (m as { payload: { id?: unknown } }).payload.id === id)
  return line ? (line as { payload: { body: string } }).payload.body : null
}
const stored = (account: ContaDeTeste, channel: string): { seq: number; payload: Record<string, unknown> }[] =>
  [...(account.vault.contents.history[channel] ?? []), ...(account.vault.contents.estadoDoCanal?.[channel] ?? [])] as never

const say = (account: ContaDeTeste, channel: string, id: string, body: string): Promise<void> =>
  account.session.send(channel, { t: "message", id, body, attachments: [], links: [], mentions: [], sentAt: Date.now() } as never, { daPessoa: true })

describe("the outbox of acts, one queue per channel (1.4.20)", () => {
  it("A-2: a delete made in the public room with no connection goes out at the next one", async () => {
    const accounts = await contasDeTeste(server, ["ana", "bruno"])
    open.push(...accounts)
    const [ana, bruno] = accounts as [ContaDeTeste, ContaDeTeste]
    for (const account of accounts) await ate(() => account.session.salaPublica.juntos, "joined", 30_000)
    const room = ana.session.salaPublica.canal!
    const box = caixaDoAnfitriao(ana.session, ana.vault, ana.backend.caixa)
    const id = crypto.randomUUID()
    await say(ana, room, id, "to delete")
    await ate(() => textOf(bruno, room, id) === "to delete", "Bruno has the message")

    ana.session.disconnect()
    await expect(box.agir(room, { t: "redact", target: id })).resolves.toBe("espera")
    expect(ana.backend.registosDaCaixa.size).toBe(1)
    await ana.session.connect()
    await ate(() => stored(bruno, room).some((e) => e.payload["t"] === "redact" && e.payload["target"] === id), "Bruno gets the delete")
    await ate(() => ana.backend.registosDaCaixa.size === 0, "the record goes")
  })

  it.each([
    ["had no connection", false],
    ["had a dead connection, so the frames left and were lost", true],
  ])("A-3, A-10: what waited on the phone does not undo what the computer did later: the phone %s", async (_name, dead) => {
    const accounts = await contasDeTeste(server, ["ana", "bruno"], { salaComum: false })
    open.push(...accounts)
    const [ana, bruno] = accounts as [ContaDeTeste, ContaDeTeste]
    const channel = await canalComTodos(server, ana, [bruno])
    const id = crypto.randomUUID()
    const phone = await emparelharAparelho(ana, "phone")
    open.push(phone)
    await ate(() => phone.session.channels.includes(channel), "the phone has the channel", 60_000)
    await say(ana, channel, id, "first")
    await ate(() => textOf(phone, channel, id) === "first" && textOf(bruno, channel, id) === "first", "everybody has the message", 30_000)

    const box = caixaDoAnfitriao(phone.session, phone.vault, phone.backend.caixa)
    if (dead) WebSocket.prototype.send = () => {}
    else phone.session.disconnect()
    expect(await box.agir(channel, { t: "edit", target: id, body: "from the phone" })).toBe(dead ? "saiu" : "espera")
    expect(await box.agir(channel, { t: "reaction", target: id, emoji: "👍", remove: false })).toBe(dead ? "saiu" : "espera")
    WebSocket.prototype.send = sendOnSocket
    phone.session.disconnect()
    await new Promise((resolve) => setTimeout(resolve, 5))
    await ana.session.reactToMessage(channel, id, "👍")
    await ana.session.reactToMessage(channel, id, "👍", true)
    await ana.session.editMessage(channel, id, "from the computer")
    await ate(() => textOf(bruno, channel, id) === "from the computer", "Bruno has the later edit")

    await phone.session.connect()
    await ate(() => phone.backend.registosDaCaixa.size === 0, "nothing waits on the phone", 30_000)
    // A later message of the phone: every earlier frame of it was read before this one.
    const last = crypto.randomUUID()
    await say(phone, channel, last, "last")
    await ate(() => textOf(bruno, channel, last) === "last", "Bruno has the phone's last message", 30_000)
    expect(textOf(bruno, channel, id)).toBe("from the computer")
    expect(textOf(phone, channel, id)).toBe("from the computer")
    const reactions = stored(bruno, channel).filter((e) => e.payload["t"] === "reaction" && e.payload["target"] === id)
    expect(reactions.sort((a, b) => a.seq - b.seq).at(-1)?.payload["remove"]).toBe(true)
  })
})
