import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { comSoLeitura } from "@enclave/protocol"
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
import type { Session } from "@enclave/client-core"

/**
 * Characterization of the permissions projection (D9 split, the permissions
 * part of stage E9, 1.3.44): the table of `permissoesEm` for the founder, an
 * admin, a role with a room override, a member and an account outside the
 * channel, in a room of a category, as the founder and a plain receiver see it,
 * and the same table read again from disk. The receivers' drop of a write the
 * table refuses is held by `session.so-leitura.rede.test.ts`. These pass on the
 * code before the move and stay green after it.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(abertas.splice(0))
})

afterAll(async () => {
  await servidor?.fechar()
})

function tabela(session: Pick<Session, "permissoesEm" | "mayWrite" | "founderOf">, canal: string, contas: Record<string, string>) {
  const linhas: Record<string, unknown> = { fundador: session.founderOf(canal) === contas["ana"] }
  for (const [nome, conta] of Object.entries(contas)) {
    linhas[nome] = {
      canal: [...session.permissoesEm(canal, conta)].sort(),
      sala: [...session.permissoesEm(canal, conta, "avisos")].sort(),
      categoria: [...session.permissoesEm(canal, conta, { categoria: "equipa" })].sort(),
    }
  }
  return linhas
}

describe("a projecção das permissões (E9, parte das permissões)", () => {
  it("a mesma tabela no fundador, num receptor e depois de reler o disco", async () => {
    const [ana, bruno, carla, dani, eva] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dani", "Eva"])
    abertas.push(ana!, bruno!, carla!, dani!, eva!)
    const canal = await canalComTodos(servidor, ana!, [bruno!, carla!, dani!])
    const contas = { ana: ana!.address, bruno: bruno!.address, carla: carla!.address, dani: dani!.address, eva: eva!.address }

    await ana!.session.defineRole(canal, { role: "guarda", name: "Guarda", powers: ["fixar"] })
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ana!.session.assignRoles(canal, carla!.address, ["guarda"])
    await ana!.session.upsertCategory(canal, { category: "equipa", position: 1 })
    await ana!.session.upsertRoom(canal, { room: "avisos", name: "avisos", category: "equipa", kind: "text" })
    // Read-only for everyone but the guards.
    await ana!.session.setSobreposicoes(canal, { sala: "avisos" }, comSoLeitura([], { soLeitura: true, quemEscreve: ["guarda"] }))
    await ate(() => !dani!.session.mayWrite(canal, "avisos") && carla!.session.mayWrite(canal, "avisos"), "a sala fica só de leitura", 30_000)

    const doFundador = tabela(ana!.session, canal, contas)
    await ate(() => JSON.stringify(tabela(dani!.session, canal, contas)) === JSON.stringify(doFundador), "a Dani lê a mesma tabela", 30_000)
    expect((doFundador["dani"] as { sala: string[] }).sala).not.toContain("escrever")
    expect((doFundador["carla"] as { sala: string[] }).sala).toContain("escrever")
    expect((doFundador["eva"] as { canal: string[] }).canal).not.toContain("gerircargos")

    await dani!.session.flush()
    const relida = await recarregar(dani!)
    expect(tabela(relida.session, canal, contas)).toEqual(doFundador)

  }, 180_000)
})
