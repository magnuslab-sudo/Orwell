import { generateIdentity, parseServerName, type ServerFrame } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NomesDaSalaPublica, type PortaDosNomes } from "./nomesPublicos.js"

/**
 * When this device asks again for a name it lacks (1.4.6).
 *
 * - A request nobody could answer (`respondem: 0`) does not start the
 *   ten-minute back-off: the next occasion asks again.
 * - A member that comes online with no name here is asked again soon.
 * - The interface's requests reach the relay, under the server's cap.
 */

const CASA = parseServerName("orwell.test")
const SALA = "#comum:orwell.test"
const eu = generateIdentity(CASA)
const ana = generateIdentity(CASA)
const bruno = generateIdentity(CASA)

function montar(respondem: () => number, comNome: Set<string> = new Set()) {
  const pedidos: string[][] = []
  const porta: PortaDosNomes = {
    identidade: () => eu,
    canal: () => SALA,
    pronto: () => true,
    pedir: async (_chave, quem) => {
      pedidos.push([...quem])
      return { t: "pub.names.pending", canal: SALA, pedido: `p${pedidos.length}`, respondem: respondem() } as ServerFrame
    },
    responder: () => {},
    meuNome: () => ({ nome: "Eu", em: 1 }),
    temNome: (address) => comNome.has(address),
    membros: () => [eu.address, ana.address, bruno.address],
    revogado: () => false,
    aplicar: () => {},
    guardados: () => ({}),
    guardar: () => {},
  }
  return { nomes: new NomesDaSalaPublica(porta), pedidos }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe("public room names: asking again (1.4.6)", () => {
  it("a request nobody could answer does not count: the next occasion asks again", async () => {
    const { nomes, pedidos } = montar(() => 0)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos).toEqual([[ana.address, bruno.address]])
    // The rest of the pass does not ask for them again.
    await vi.advanceTimersByTimeAsync(20_000)
    expect(pedidos.length).toBe(1)
    // A new occasion (a message, the member list) asks again.
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos.length).toBe(2)
  })

  it("a request somebody was to answer waits ten minutes", async () => {
    const { nomes, pedidos } = montar(() => 1)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(pedidos.length).toBe(1)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(pedidos.length).toBe(1)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos.length).toBe(2)
  })

  it("a member with no name that comes online is asked again, even inside the back-off", async () => {
    const { nomes, pedidos } = montar(() => 1, new Set([bruno.address]))
    nomes.agendar()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(pedidos).toEqual([[ana.address]])
    nomes.aoFicarOnline(ana.address)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(pedidos[1]).toEqual([ana.address])
    // With a name, or not a member, or me: nothing more for them.
    nomes.aoFicarOnline(bruno.address)
    nomes.aoFicarOnline(eu.address)
    nomes.aoFicarOnline("@ninguem:orwell.test")
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pedidos.filter((quem) => quem.includes(ana.address)).length).toBe(2)
    expect(pedidos.flat()).not.toContain(eu.address)
    expect(pedidos.flat()).not.toContain("@ninguem:orwell.test")
  })

  it("the interface asks at once for members with no name, once a minute each, under the cap", async () => {
    const { nomes, pedidos } = montar(() => 1, new Set([bruno.address]))
    nomes.pedirDaInterface([ana.address, bruno.address, eu.address, "@ninguem:orwell.test"])
    await vi.advanceTimersByTimeAsync(0)
    expect(pedidos).toEqual([[ana.address]])
    nomes.pedirDaInterface([ana.address])
    await vi.advanceTimersByTimeAsync(0)
    expect(pedidos.length).toBe(1)
  })

  it("never more than 10 requests a minute from this device (the server allows 12)", async () => {
    const { nomes, pedidos } = montar(() => 1)
    for (let i = 0; i < 25; i++) await nomes.pedirJa([ana.address])
    expect(pedidos.length).toBe(10)
    await vi.advanceTimersByTimeAsync(61_000)
    await nomes.pedirJa([ana.address])
    expect(pedidos.length).toBeGreaterThan(10)
  })
})
