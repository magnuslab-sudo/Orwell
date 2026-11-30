import { afterEach, beforeEach, describe, expect, it } from "vitest"
// The harness builds sessions from the package (dist), so the statics are set there.
import { Session } from "@enclave/client-core"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A message written while the channel catches up waits for the whole recovery,
 * not only for its first pass (audit A-020).
 *
 * A person's send waits while `aRecuperar(channel)` is true. Between two
 * recovery passes the channel is only in the scheduled continuation, and
 * `aRecuperar` did not count it: the send left at the end of the first pass,
 * in the epoch that pass had reached. With the room three or more commits
 * ahead, nobody could open it, and the sender saw it as sent.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const paginas = Session.PAGINAS_POR_PASSAGEM
const eventos = Session.EVENTOS_POR_PAGINA
const pausa = Session.PAUSA_ENTRE_PASSAGENS_MS

beforeEach(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  Session.PAGINAS_POR_PASSAGEM = paginas
  Session.EVENTOS_POR_PAGINA = eventos
  Session.PAUSA_ENTRE_PASSAGENS_MS = pausa
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

describe("a send during a recovery of several passes", () => {
  it("a send between two recovery passes waits for the next pass, and the room can read it", async () => {
    const contas = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dinis", "Eva", "Fabio"])
    abertas.push(...contas)
    const [ana, bruno, ...novos] = contas as [ContaDeTeste, ContaDeTeste, ...ContaDeTeste[]]
    const canal = await canalComTodos(servidor, ana, [bruno])
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    bruno.session.disconnect()
    // Away: lines first, then the room moves four commits ahead.
    for (let i = 0; i < 10; i++) {
      await ana.session.send(canal, { t: "message", id: `m-atrasada-${i}`, sentAt: Date.now(), body: `atrasada-${i}`, attachments: [], mentions: [], links: [] })
    }
    for (const novo of novos) {
      await ana.session.seat(canal, novo.address)
      await ate(() => novo.session.channels.includes(canal), `${novo.nome} entra no canal`)
    }
    // One pass reads one page of 5: only old lines. The commits are for the next passes.
    Session.PAGINAS_POR_PASSAGEM = 1
    Session.EVENTOS_POR_PAGINA = 5
    Session.PAUSA_ENTRE_PASSAGENS_MS = 1_000
    await bruno.session.connect()
    await bruno.session.send(
      canal,
      { t: "message", id: "m-na-recuperacao", sentAt: Date.now(), body: "na-recuperacao", attachments: [], mentions: [], links: [] },
      { daPessoa: true },
    )
    // The send left after the whole backlog: Bruno had read every line by then.
    const deBruno = (): string[] => (bruno.vault.contents.history[canal] ?? []).map((m) => String((m.payload as { body?: unknown }).body ?? ""))
    expect(deBruno().filter((t) => t.startsWith("atrasada-"))).toHaveLength(10)
    // And it left in the room's epoch: Ana opens it.
    const deAna = (): string[] => (ana.vault.contents.history[canal] ?? []).map((m) => String((m.payload as { body?: unknown }).body ?? ""))
    await ate(() => deAna().includes("na-recuperacao"), "a Ana lê o que o Bruno escreveu na recuperação", 20_000)
    expect(deAna()).toContain("na-recuperacao")
  }, 120_000)
})
