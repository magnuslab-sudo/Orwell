import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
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

/*
  Q-1: a report goes to the whole group, so it never carries what was said before
  the last person joined. A member that lost some of those lines asks a member
  for them device to device. Real sessions against a real server.
*/

let server: ServidorDeTeste
const open: ContaDeTeste[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(open.splice(0))
})

afterAll(async () => {
  await server?.fechar()
})

async function accounts(...names: string[]): Promise<ContaDeTeste[]> {
  const made = await contasDeTeste(server, names)
  open.push(...made)
  return made
}

const message = (body: string) => ({ t: "message", id: crypto.randomUUID(), body, sentAt: Date.now(), attachments: [] }) as never
const lines = (who: ContaDeTeste, channel: string): string[] =>
  who.session
    .history(channel)
    .map((entry) => String(entry.payload["body"] ?? ""))
    .filter((body) => body.startsWith("m"))

describe("conversation from before the last join", () => {
  it("comes back from a member, device to device", async () => {
    const [ana, bruno, carla] = await accounts("Ana", "Bruno", "Carla")
    const channel = await canalComTodos(server, ana!, [bruno!])
    for (let i = 0; i < 20; i++) await ana!.session.send(channel, message(`m${i}`))
    await ate(() => lines(bruno!, channel).length === 20, "Bruno reads the 20")
    const seqs = ana!.session.history(channel).filter((e) => String(e.payload["body"] ?? "").startsWith("m")).map((e) => e.seq)
    const lost = new Set(seqs.slice(5, 10))
    await bruno!.vault.update((contents) => {
      contents.history[channel] = (contents.history[channel] ?? []).filter((entry) => !lost.has(entry.seq))
      contents.lacunas = { ...contents.lacunas, [channel]: [...lost].map((seq) => ({ seq, minuto: Math.floor(Date.now() / 60_000) - 5 })) }
    })
    expect(lines(bruno!, channel)).toHaveLength(15)
    await ana!.session.seat(channel, carla!.address)
    await ate(() => carla!.session.channels.includes(channel), "Carla is in")

    bruno!.session.disconnect()
    await bruno!.session.connect()
    await ate(() => lines(bruno!, channel).length === 20, "Bruno has the five again", 60_000)
    await ate(() => bruno!.session.estadoDaSincronia().find((c) => c.channel === channel)?.estado === "igual", "and only then is equal", 30_000)
    expect(ana!.session.estatisticasDosMembros.paginasServidas).toBeGreaterThan(0)
  }, 120_000)

  it("the first commit after opening the app, a departure, does not raise the floor", async () => {
    const [ana, bruno, carla] = await accounts("Ana", "Bruno", "Carla")
    const channel = await canalComTodos(server, ana!, [bruno!, carla!])
    const floor = (who: ContaDeTeste): number | undefined =>
      (who.vault.contents as { sincronia?: { piso?: Record<string, number> } }).sincronia?.piso?.[channel]
    for (let i = 0; i < 5; i++) await ana!.session.send(channel, message(`m${i}`))
    await ate(() => lines(bruno!, channel).length === 5, "Bruno reads the five")
    const before = floor(bruno!)
    bruno!.session.disconnect()
    const again = { ...bruno!, ...(await recarregar(bruno!)) }
    open.push(again)
    again.session.loadIdentity()
    await again.session.connect()
    await ana!.session.expel(channel, carla!.address)
    await ate(() => !again.session.membersOf(channel).includes(carla!.address), "Bruno sees Carla out")
    expect(floor(again)).toBe(before)
  }, 60_000)
})
