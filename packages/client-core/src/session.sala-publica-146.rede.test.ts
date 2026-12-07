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
 * Names in the public room, 1.4.6, with real sessions against a real server.
 *
 * - A member asked for while offline (nobody could answer) is asked again when
 *   it comes online, with no change to the member list (R1, R3).
 * - The interface's request for a name (member list, a message on screen)
 *   reaches the relay: the public room has no MLS group (R2).
 */

vi.setConfig({ testTimeout: 120_000 })

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

async function subir(): Promise<ServidorDeTeste> {
  servidor = await levantarServidor({
    salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000, leiturasPorMinuto: 10_000 },
  })
  return servidor
}

async function conta(s: ServidorDeTeste, nome: string): Promise<ContaDeTeste> {
  const [nova] = await contasDeTeste(s, [nome.toLowerCase()])
  const c = nova as ContaDeTeste
  contas.push(c)
  await c.session.updateProfile({ displayName: nome, donations: [] })
  return c
}

const nomeEm = (quem: ContaDeTeste, de: ContaDeTeste): unknown => quem.vault.contents.directory[de.address]?.payload["displayName"]
const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("public room 1.4.6: names of members who come online", () => {
  it("a member asked for while offline is asked again when it comes online (presence only)", async () => {
    const s = await subir()
    const ana = await conta(s, "AnaQx8")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    ana.session.disconnect()
    const novo = await conta(s, "NovoQx8")
    await ate(() => novo.session.salaPublica.juntos, "Novo joined")
    await esperar(2_000)
    novo.session.disconnect()

    // Ana comes back: Novo is a member, offline, and nobody holds his name. Her
    // request finds nobody to answer it (1.4.5 then waited ten minutes).
    await ana.session.connect()
    await ate(() => ana.session.salaPublica.juntos, "Ana is back")
    await esperar(8_000)
    expect(nomeEm(ana, novo)).not.toBe("NovoQx8")

    // Novo reconnects: no change to the member list, only his presence.
    await novo.session.connect()
    await ate(() => nomeEm(ana, novo) === "NovoQx8", "Ana shows Novo's name", 30_000)
  })

  it("the interface's request for a name in the public room reaches the relay", async () => {
    const s = await subir()
    const ana = await conta(s, "AnaQx9")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    // Novo joins with no name yet: Ana's request for it is answered by nobody, and the queue waits ten minutes.
    const [semNome] = await contasDeTeste(s, ["novoqx9"], { salaComum: false })
    const novo = semNome as ContaDeTeste
    contas.push(novo)
    await novo.session.updateProfile({ displayName: "", donations: [] })
    await novo.session.escolherSalaComum(true)
    await ate(() => novo.session.salaPublica.juntos, "Novo joined")
    await ate(() => ana.session.membersOf(s.sala).map(String).includes(novo.address), "Ana lists Novo")
    await esperar(8_000)
    expect(nomeEm(ana, novo)).toBeUndefined()
    // Now he chooses a name.
    await novo.session.updateProfile({ displayName: "NovoQx9", donations: [] })
    await esperar(8_000)
    const antes = s.enclave.salaPublica?.metricas().pedidosDeNomes ?? 0
    // What the member list or a message on screen does.
    ana.session.pedirPerfisDe(s.sala, [novo.address])
    await ate(() => (s.enclave.salaPublica?.metricas().pedidosDeNomes ?? 0) > antes, "a request went to the relay", 3_000)
    await ate(() => nomeEm(ana, novo) === "NovoQx9", "Ana shows Novo's name", 30_000)
  })
})
