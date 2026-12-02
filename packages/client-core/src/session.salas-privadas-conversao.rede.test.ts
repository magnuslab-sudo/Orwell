import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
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
 * D6: a restricted category from before 1.4.0 is made private, and its old
 * messages are copied into the new group with their authors' own signatures.
 *
 * Ana founds; Bruno holds `equipa`; Carla holds nothing. The category "Staff" is
 * restricted to `equipa` the old way (hidden, not private): every member holds its
 * keys. Bruno wrote in it. Ana converts it.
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

const dizer = (conta: ContaDeTeste, canal: string, id: string, corpo: string, room?: string): Promise<void> =>
  conta.session.send(canal, mensagemAEnviar(corpo, room, undefined, { id, sentAt: Date.now() }))

const entradas = (conta: ContaDeTeste, canal: string) =>
  conta.session.history(canal).filter((entrada) => typeof (entrada.payload as { body?: unknown }).body === "string")

describe("converter uma categoria restrita em privada (D6)", () => {
  it(
    "copia as mensagens antigas com o autor original, apaga as salas no pai, e quem não tem acesso não recebe a cópia",
    async () => {
      const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
      abertas.push(ana!, bruno!, carla!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ana!.session.upsertCategory(pai, { category: "Staff", position: 500, roles: ["equipa"] })
      await ana!.session.upsertRoom(pai, { room: "staff-geral", name: "staff-geral", category: "Staff", kind: "text", position: 510 })
      await ate(() => bruno!.session.roomsOf(pai).some((sala) => sala.room === "staff-geral"), "o Bruno vê a sala restrita", 30_000)
      await ate(() => bruno!.session.rolesFor(pai, bruno!.address).includes("equipa"), "o Bruno sabe do cargo", 30_000)
      await dizer(bruno!, pai, "bruno-velha-001", "mensagem-antiga-do-bruno", "staff-geral")
      await dizer(ana!, pai, "ana-velha-0001", "mensagem-antiga-da-ana", "staff-geral")
      await ate(() => entradas(ana!, pai).some((e) => (e.payload as { body?: string }).body === "mensagem-antiga-do-bruno"), "a Ana tem a do Bruno", 30_000)

      const filho = await ana!.session.converterCategoriaEmPrivada(pai, "Staff")

      // Bruno is seated and reads the old messages, each under its own author.
      await ate(() => bruno!.session.channels.includes(filho), "o Bruno entra na categoria privada", 30_000)
      await ate(() => entradas(bruno!, filho).some((e) => (e.payload as { body?: string }).body === "mensagem-antiga-do-bruno"), "a cópia chega ao Bruno", 30_000).catch((erro) => { console.log("DEBUG", bruno!.avisos.slice(-60), bruno!.session.channels.length); throw erro })
      const doBruno = entradas(bruno!, filho).find((e) => (e.payload as { body?: string }).body === "mensagem-antiga-do-bruno")!
      expect(doBruno.sender).toBe(bruno!.address)
      expect(doBruno.copiadaPor).toBeUndefined()
      const daAna = entradas(bruno!, filho).find((e) => (e.payload as { body?: string }).body === "mensagem-antiga-da-ana")
      expect(daAna?.sender).toBe(ana!.address)
      expect(bruno!.session.roomsOf(filho).map((sala) => sala.room)).toContain("staff-geral")

      // The rooms leave the parent for everyone.
      for (const conta of [bruno!, carla!]) {
        await ate(() => !conta.session.roomsOf(pai).some((sala) => sala.room === "staff-geral"), `${conta.nome} já não vê a sala no pai`, 30_000)
      }
      // Carla never gets the child.
      expect(carla!.session.channels).not.toContain(filho)
      expect(JSON.stringify(carla!.vault.contents)).not.toContain(filho)

      // Carla is given the role later: she is seated, and the old messages reach her too,
      // still under their own authors (resent as `filho.copia`, checked against the parent).
      await ana!.session.assignRoles(pai, carla!.address, ["equipa"])
      await ate(() => carla!.session.channels.includes(filho), "a Carla entra depois da conversão", 60_000)
      await ate(() => entradas(carla!, filho).some((e) => (e.payload as { body?: string }).body === "mensagem-antiga-do-bruno"), "a cópia chega à Carla", 60_000)
      const paraCarla = entradas(carla!, filho).find((e) => (e.payload as { body?: string }).body === "mensagem-antiga-do-bruno")!
      expect(paraCarla.sender).toBe(bruno!.address)
      expect(paraCarla.copiadaPor).toBeUndefined()
      // Bruno already had them: nothing twice.
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      expect(entradas(bruno!, filho).filter((e) => (e.payload as { body?: string }).body === "mensagem-antiga-do-bruno").length).toBe(1)
    },
    180_000,
  )
})
