import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { PRAZO_DO_LUGAR_MS } from "./canaisSaidos.js"
import type { Session } from "./session.js"

/**
 * A channel the account left or deleted stays out of "joining the channel"
 * (fix of 30/11/2026, reported on 1.3.37: "a channel that I left or deleted
 * shows 'Joining channel' for days").
 *
 * The line is `seatsPending`. Three ways kept a gone channel there:
 *
 * 1. "Sync the account" (`resyncWelcomes`) empties the dead Welcome marks, the
 *    server re-delivers the old Welcome of the channel just left, it cannot open,
 *    and a dead Welcome for a channel with no group became a seat to ask.
 * 2. A sibling device still waiting for its seat there never heard of the exit.
 * 3. Nothing had a deadline shorter than thirty days.
 */

let servidor: ServidorDeTeste
const abertas: { session: Session }[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  for (const conta of abertas.splice(0)) conta.session.disconnect()
})

afterAll(async () => {
  await servidor?.fechar()
})

const pausa = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe("a channel the account left", () => {
  it("does not come back as joining when Sync the account re-delivers its old Welcome", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, bruno!, [ana!])

    await ana!.session.leaveChannel(canal)
    expect(ana!.session.channels).not.toContain(canal)
    expect(ana!.session.seatsPending()).not.toContain(canal)

    // "Sync the account": the server sends every pending Welcome again, the old one of this channel too.
    const mortosAntes = ana!.avisos.filter((codigo) => codigo === "welcome-dead").length
    await ana!.session.resyncWelcomes()
    await ate(() => ana!.avisos.filter((codigo) => codigo === "welcome-dead").length > mortosAntes, "the old Welcome comes back and dies", 15_000)
    await ana!.session.flush()

    expect(ana!.vault.contents.lugaresPorPedir?.[canal]).toBeUndefined()
    expect(ana!.session.seatsPending()).not.toContain(canal)
  }, 90_000)

  it("leaves the joining list of a sibling device that was still waiting for its seat", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, bruno!, [ana!])
    await bruno!.session.send(canal, { t: "message", body: "hello", sentAt: Date.now(), id: "m-fantasma-1" })
    await ate(() => ana!.session.history(canal).some((e) => e.payload["body"] === "hello"), "Ana reads Bruno")

    const telemovel = await emparelharAparelho(ana!)
    abertas.push(telemovel)
    await ate(() => telemovel.session.channels.includes(canal), "the phone is seated in the channel", 60_000)
    await ate(() => telemovel.session.history(canal).length > 0, "the phone has the history", 60_000)

    // The phone loses its group state there, offline: back on, it asks for its seat ("joining").
    telemovel.session.disconnect()
    await telemovel.vault.update((contents) => {
      delete contents.groups[canal]
      if (contents.gruposNoArmazem) delete contents.gruposNoArmazem.canais[canal]
    })
    await telemovel.session.flush()

    // Meanwhile the account leaves the channel on the computer.
    await ana!.session.leaveChannel(canal)
    await ate(() => !bruno!.session.membersOf(canal).map(String).includes(ana!.address), "Bruno removes Ana's leaves", 30_000)

    const outra = await recarregar(telemovel, "frase-do-telemovel")
    outra.session.loadIdentity()
    await outra.session.connect()
    abertas.push(outra)

    await ate(() => !outra.session.seatsPending().includes(canal), "the phone drops the channel it no longer has a reason to join", 30_000)
    expect(outra.vault.contents.lugaresPorPedir?.[canal]).toBeUndefined()
  }, 180_000)
})

describe("a seat request nobody answers", () => {
  it("is dropped past the deadline, and the stuck ones with no trace go on the first start", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const conta = ana as ContaDeTeste
    const antigo = `!velho${"a".repeat(20)}:${servidor.casa}`
    const semRasto = `!semrasto${"b".repeat(18)}:${servidor.casa}`
    conta.session.disconnect()
    await conta.vault.update((contents) => {
      const agora = Date.now()
      contents.lugaresPorPedir = {
        ...contents.lugaresPorPedir,
        // Asked for longer than the deadline, with history (a lost group state nobody answered).
        [antigo]: { desde: agora - PRAZO_DO_LUGAR_MS - 60_000, tentativas: 40, proxima: 0 },
        // A recent request with nothing of the channel here: the dead Welcome of a channel left before this fix.
        [semRasto]: { desde: agora - 60_000, tentativas: 3, proxima: 0 },
      }
      contents.history[antigo] = [{ seq: 1, sender: conta.address, at: agora - PRAZO_DO_LUGAR_MS - 120_000, payload: { t: "message", body: "x", sentAt: 1, id: "m-velho-1" } }]
      delete contents.lugaresLimpos
    })
    await conta.session.flush()

    const outra = await recarregar(conta)
    outra.session.loadIdentity()
    await outra.session.connect()
    abertas.push(outra)
    await pausa(500)
    await outra.session.flush()

    expect(outra.session.seatsPending()).not.toContain(antigo)
    expect(outra.session.seatsPending()).not.toContain(semRasto)
    expect(outra.vault.contents.lugaresPorPedir?.[antigo]).toBeUndefined()
    expect(outra.vault.contents.lugaresPorPedir?.[semRasto]).toBeUndefined()
  }, 60_000)
})
