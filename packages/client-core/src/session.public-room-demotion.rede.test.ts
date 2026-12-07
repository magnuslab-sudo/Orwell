import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * State written by a member who is demoted later (1.4.7, U10), with real
 * sessions against a real server at production limits.
 *
 * Bruno, an admin, makes a role, gives it to Carla, and makes a room. The
 * founder then takes Bruno's admin role away. A device that arrives after the
 * demotion reads the stored state, where every row of Bruno's was accepted
 * when it was sent. It must see the same room, role and assignment as the
 * devices that were there.
 */

vi.setConfig({ testTimeout: 180_000 })

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

async function conta(s: ServidorDeTeste, nome: string): Promise<ContaDeTeste> {
  const [nova] = await contasDeTeste(s, [nome.toLowerCase()])
  const c = nova as ContaDeTeste
  contas.push(c)
  return c
}

const temSala = (c: ContaDeTeste, sala: string, room: string): boolean => c.session.roomsOf(sala).some((r) => r.room === room)
const temCargo = (c: ContaDeTeste, sala: string, role: string): boolean => c.session.rolesOf(sala).some((r) => r.role === role)

describe("public room: state by a later-demoted member (1.4.7, U10)", () => {
  it("a fresh device that joins after the demotion still sees the role, the assignment and the room", async () => {
    servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } })
    const s = servidor
    const ana = await conta(s, "AnaDem")
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    const bruno = await conta(s, "BrunoDem")
    const carla = await conta(s, "CarlaDem")
    await ate(() => bruno.session.salaPublica.juntos && carla.session.salaPublica.juntos, "Bruno and Carla joined", 30_000)

    await ana.session.defineRole(s.sala, { role: "extra", name: "Extra", powers: [], rank: 2 })
    await ana.session.assignRole(s.sala, bruno.address, true)
    await ate(() => bruno.session.mayModerate(s.sala), "Bruno is an admin", 30_000)

    await bruno.session.defineRole(s.sala, { role: "ajuda", name: "Ajuda", powers: [], rank: 1 })
    await bruno.session.assignRoles(s.sala, carla.address, ["ajuda"])
    await bruno.session.upsertRoom(s.sala, { room: "da-bruno", name: "Sala do Bruno", kind: "text" })
    await ate(
      () => temCargo(ana, s.sala, "ajuda") && ana.session.rolesFor(s.sala, carla.address).includes("ajuda") && temSala(ana, s.sala, "da-bruno"),
      "Ana sees Bruno's role, Carla's assignment and Bruno's room",
      30_000,
    )

    // The founder demotes Bruno.
    await ana.session.assignRole(s.sala, bruno.address, false)
    await ate(() => !bruno.session.mayModerate(s.sala), "Bruno is no longer an admin", 30_000)

    // A device that was never there.
    const dario = await conta(s, "DarioDem")
    await ate(() => dario.session.salaPublica.juntos, "Dario joined", 30_000)
    await ate(() => dario.session.rolesFor(s.sala, bruno.address).length === 0 && temCargo(dario, s.sala, "extra"), "Dario read the state", 30_000)
    // Give the fold its passes, then compare with the founder's view.
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    expect({
      cargo: temCargo(dario, s.sala, "ajuda"),
      atribuicao: dario.session.rolesFor(s.sala, carla.address),
      sala: temSala(dario, s.sala, "da-bruno"),
    }).toEqual({ cargo: true, atribuicao: ["ajuda"], sala: true })
    // And no refusal at production limits.
    expect(s.enclave.salaPublica?.metricas().recusados["pub-ritmo"] ?? 0).toBe(0)
  })
})
