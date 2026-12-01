import type { Payload } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { TECTOS_DA_SINCRONIA } from "@enclave/client-core"

/**
 * P-06, the gap note (1.3.42), against a real server.
 *
 * A gap is recorded when a frame in an epoch this device had does not decrypt.
 * Making one on purpose needs a lost epoch key, so these tests write the gap
 * into the vault as `#anotarLacuna` would (seq and server minute), and then
 * let the real app do the rest: the members' comparison, the note, "Try again".
 *
 *  - a gap whose message a member sends back heals by itself; the note never shows;
 *  - a gap with nothing behind it (a signal, a report: frames never stored) heals
 *    when a comparison with a member ends equal; the note never shows;
 *  - with no member to answer, the note shows; "Try again" heals it when a member is back.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const tectos = { ...TECTOS_DA_SINCRONIA }

beforeAll(async () => {
  servidor = await levantarServidor({ sinal: { porMinutoPorLigacao: 100_000, bytesPorCanalPorMinuto: 1024 * 1024 * 1024 } })
}, 30_000)
afterEach(() => {
  desligarContas(abertas.splice(0))
  Object.assign(TECTOS_DA_SINCRONIA, tectos)
})
afterAll(async () => {
  await servidor?.fechar()
})

const linha = (corpo: string): Payload =>
  ({ t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: corpo, attachments: [], links: [], mentions: [] }) as unknown as Payload
const minutoAntes = (): number => Math.floor(Date.now() / 60_000) - 2
const mostradas = (conta: ContaDeTeste, canal: string): number[] | undefined => conta.session.estadoDaSincronia().find((e) => e.channel === canal)?.lacunas
const guardadas = (conta: ContaDeTeste, canal: string): number[] => (conta.vault.contents.lacunas?.[canal] ?? []).map((l) => l.seq)

async function par(nomes: [string, string]): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; canal: string }> {
  const [ana, bruno] = await contasDeTeste(servidor, nomes, { salaComum: false })
  abertas.push(ana!, bruno!)
  const canal = await canalComTodos(servidor, ana!, [bruno!])
  return { ana: ana!, bruno: bruno!, canal }
}

describe("P-06: gaps heal, and the note shows only when nobody can send what is missing", { timeout: 120_000 }, () => {
  it("a gap with nothing behind it heals when the comparison with a member ends equal; the note never shows", async () => {
    const { ana, bruno, canal } = await par(["Ana", "Bruno"])
    await ana.session.send(canal, linha("um"))
    await ate(() => (bruno.vault.contents.history[canal] ?? []).length > 0, "Bruno has the message")
    // A frame Bruno could not read, with no stored entry behind it (a signal, a report): seq 0 is never stored.
    await bruno.vault.update((c) => {
      c.lacunas = { [canal]: [{ seq: 0, minuto: minutoAntes() }] }
    })
    const vistas: (number[] | undefined)[] = []
    bruno.session.on("sincronia", (e) => {
      if (e.channel === canal) vistas.push(e.lacunas)
    })
    expect(mostradas(bruno, canal)).toBeUndefined()
    // Bruno's own summary does not count (nobody may answer it); Ana's does, when her clock or a presence says it.
    await bruno.session.anunciarResumo(canal)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(guardadas(bruno, canal)).toEqual([0])
    await ana.session.anunciarResumo(canal)
    await ate(() => guardadas(bruno, canal).length === 0, "Ana's summary is heard, equal, and the gap leaves the vault", 30_000)
    expect(mostradas(bruno, canal)).toBeUndefined()
    expect(vistas.every((l) => l === undefined)).toBe(true)
  })

  it("a gap whose message is stored again (a member sent it) heals", async () => {
    const { ana, bruno, canal } = await par(["Carla", "Duarte"])
    await ana.session.send(canal, linha("dois"))
    await ate(() => (bruno.vault.contents.history[canal] ?? []).some((e) => e.seq >= 0), "Duarte has the message")
    const seq = bruno.vault.contents.history[canal]!.find((e) => e.seq >= 0)!.seq
    await bruno.vault.update((c) => {
      c.lacunas = { [canal]: [{ seq, minuto: Math.floor(Date.now() / 60_000) }] }
    })
    expect(mostradas(bruno, canal)).toBeUndefined()
    await bruno.session.flush()
    expect(guardadas(bruno, canal)).toEqual([])
  })

  it("with no member to answer, the note shows; Try again heals it when a member is back", async () => {
    TECTOS_DA_SINCRONIA.semProgressoMs = 1_000
    const { ana, bruno, canal } = await par(["Eva", "Filipe"])
    await ana.session.send(canal, linha("tres"))
    await ate(() => (bruno.vault.contents.history[canal] ?? []).length > 0, "Filipe has the message")
    ana.session.disconnect()
    await bruno.vault.update((c) => {
      c.lacunas = { [canal]: [{ seq: 0, minuto: minutoAntes() }] }
    })
    await bruno.session.anunciarResumo(canal)
    await ate(() => (mostradas(bruno, canal) ?? []).length === 1, "with nobody to answer, the note shows", 60_000)
    // Ana is back; "Try again" asks the members now.
    await ana.session.connect()
    await ate(() => ana.session.channels.includes(canal), "Ana is back")
    const ate2 = Date.now() + 40_000
    while (Date.now() < ate2 && mostradas(bruno, canal) !== undefined) {
      await bruno.session.anunciarResumo(canal)
      await new Promise((resolve) => setTimeout(resolve, 2_000))
    }
    expect(mostradas(bruno, canal)).toBeUndefined()
  })
})
