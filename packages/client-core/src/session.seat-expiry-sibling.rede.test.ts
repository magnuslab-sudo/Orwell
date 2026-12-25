import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  emparelharAparelho,
  levantarServidor,
  recarregar,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { PRAZO_DO_LUGAR_MS } from "./canaisSaidos.js"
import type { Session } from "./session.js"

/**
 * A seat request that expires on one device does not take the channel from the
 * account's other devices (1.4.17.1).
 *
 * The subscription on the server is per ACCOUNT, and `channel.unsubscribe`
 * deletes it. A device with no group in a channel used to send that frame when
 * its own seat request stopped (past the deadline, or swept as stuck). A sibling
 * that held the group kept working until its next connection; then the server no
 * longer knew the account there, refused its sends with `no-seat`, and the
 * channel read "this channel no longer exists here". With the Welcome that
 * seated the account gone by retention, nothing gave the subscription back.
 */

let servidor: ServidorDeTeste
const abertas: { session: Session }[] = []

beforeEach(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  for (const conta of abertas.splice(0)) conta.session.disconnect()
  await servidor?.fechar()
})

const pausa = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function noServidor<T>(ler: (base: DatabaseSync) => T): T {
  const base = new DatabaseSync(servidor.baseDeDados)
  try {
    return ler(base)
  } finally {
    base.close()
  }
}

function subscricoes(canal: string, address: string): number {
  return noServidor((base) => (base.prepare("SELECT COUNT(*) AS n FROM subscriptions WHERE channel = ? AND address = ?").get(canal, address) as { n: number }).n)
}

function corpos(session: Session, canal: string): string[] {
  return session
    .history(canal)
    .map((entrada) => entrada.payload["body"])
    .filter((corpo): corpo is string => typeof corpo === "string")
}

describe("a seat request that expires on a device with no group", () => {
  it("leaves the account subscribed: a sibling that holds the group reconnects and still sends", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, bruno!, [ana!])
    await bruno!.session.send(canal, { t: "message", body: "before", sentAt: Date.now(), id: "m-expiry-0001" })
    await ate(() => corpos(ana!.session, canal).includes("before"), "Ana reads Bruno")

    const telemovel = await emparelharAparelho(ana!)
    abertas.push(telemovel)
    await ate(() => telemovel.session.channels.includes(canal), "the phone is seated in the channel", 60_000)

    // The phone loses everything of the channel but an old seat request, past its deadline.
    telemovel.session.disconnect()
    await telemovel.vault.update((contents) => {
      delete contents.groups[canal]
      if (contents.gruposNoArmazem) delete contents.gruposNoArmazem.canais[canal]
      delete contents.history[canal]
      if (contents.estadoDoCanal) delete contents.estadoDoCanal[canal]
      contents.lugaresPorPedir = {
        ...contents.lugaresPorPedir,
        [canal]: { desde: Date.now() - PRAZO_DO_LUGAR_MS - 60_000, tentativas: 40, proxima: 0 },
      }
    })
    await telemovel.session.flush()

    // Retention on the server: the Welcomes that seated the account are gone, the subscription is all that is left.
    noServidor((base) => base.prepare("DELETE FROM events WHERE channel = ? AND kind = 'welcome'").run(canal))
    expect(subscricoes(canal, ana!.address)).toBe(1)

    const expirados: string[] = []
    const outro = await recarregar(telemovel, "frase-do-telemovel")
    outro.session.on("status", (evento) => {
      if (evento.code === "seat-request-expired" && evento.channel) expirados.push(evento.channel)
    })
    outro.session.loadIdentity()
    await outro.session.connect()
    abertas.push(outro)
    await ate(() => expirados.includes(canal), "the phone stops asking for the seat", 30_000)
    expect(outro.session.channels).not.toContain(canal)
    // Whatever the phone sends when the request stops has reached the server by now.
    await pausa(1_000)

    // The computer, which holds the group, comes back on a new connection.
    ana!.session.disconnect()
    const orfaos: string[] = []
    const computador = await recarregar(ana!)
    computador.session.on("status", (evento) => {
      if (evento.code === "channel-orphaned" && evento.channel) orfaos.push(evento.channel)
    })
    computador.session.loadIdentity()
    await computador.session.connect()
    abertas.push(computador)
    await ate(() => computador.session.channels.includes(canal), "the computer still has the channel")

    await computador.session.send(canal, { t: "message", body: "after", sentAt: Date.now(), id: "m-expiry-0002" })
    await ate(() => corpos(bruno!.session, canal).includes("after"), "Bruno reads what the computer sent", 30_000)
    expect(orfaos).toEqual([])
    // And the cause, as the server holds it: the account is still subscribed.
    expect(subscricoes(canal, ana!.address)).toBe(1)
  }, 180_000)
})
