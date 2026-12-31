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
 * D2, "can be opened later" (1.4.0): a private room returns to its community.
 *
 * Ana founds; Bruno holds `equipa`; Carla holds nothing. Ana and Bruno talk in a private
 * room for `equipa`; then Ana opens it. Every member gains the room, its history arrives
 * in the community with the authors' own signatures (made over the room's own address),
 * and the room's group is retired on every device that held it.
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

const linha = (conta: ContaDeTeste, canal: string, corpo: string) =>
  conta.session.history(canal).find((entrada) => (entrada.payload as { body?: unknown }).body === corpo)

describe("abrir uma sala privada (D2)", () => {
  it(
    "a sala volta à comunidade com a sua história assinada, e o grupo da sala é retirado",
    async () => {
      const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
      abertas.push(ana!, bruno!, carla!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ate(() => bruno!.session.rolesFor(pai, bruno!.address).includes("equipa"), "o Bruno sabe do cargo", 30_000)
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: ["equipa"], members: [] },
        salas: [{ room: "projecto", name: "projecto-x", kind: "text", position: 100 }],
      })
      await ate(() => bruno!.session.salasPrivadas.paiDe(filho) === pai, "o Bruno está na sala", 30_000)
      await dizer(ana!, filho, "ana-proj-00001", "plano-da-ana", "projecto")
      await dizer(bruno!, filho, "bruno-proj-0001", "ideia-do-bruno", "projecto")
      await ate(() => linha(ana!, filho, "ideia-do-bruno") !== undefined, "a Ana tem a do Bruno", 30_000)
      expect(carla!.session.roomsOf(pai).some((sala) => sala.room === "projecto")).toBe(false)

      // Only the founder or an admin opens it.
      await expect(bruno!.session.salasPrivadas.abrirSala(filho)).rejects.toThrow(/may not manage this private room/)
      expect(await ana!.session.salasPrivadas.abrirSala(filho)).toBe(2)

      // Carla gains the room and its history, each line under its own author, signed.
      await ate(() => carla!.session.roomsOf(pai).some((sala) => sala.room === "projecto"), "a Carla vê a sala na comunidade", 30_000)
      await ate(() => linha(carla!, pai, "ideia-do-bruno") !== undefined, "a história chega à Carla", 30_000)
      const doBruno = linha(carla!, pai, "ideia-do-bruno")!
      expect(doBruno.sender).toBe(bruno!.address)
      expect(doBruno.copiadaPor).toBeUndefined()
      expect(doBruno.copiadoDe).toBe(filho)
      // In the room it was said in, not in the community's default room.
      expect((doBruno.payload as { room?: unknown }).room).toBe("projecto")
      expect(linha(carla!, pai, "plano-da-ana")?.sender).toBe(ana!.address)
      // Bruno held the room's group: he gets the lines in the community too, once each.
      await ate(() => linha(bruno!, pai, "plano-da-ana") !== undefined, "o Bruno tem a linha da Ana na comunidade", 30_000)
      // Ana's own device holds the same lines in the community.
      expect(linha(ana!, pai, "ideia-do-bruno")?.sender).toBe(bruno!.address)

      // The room's group is retired everywhere it was held.
      expect(ana!.session.channels).not.toContain(filho)
      await ate(() => !bruno!.session.channels.includes(filho), "o Bruno deixa o grupo da sala", 30_000)
      // And the room is now an ordinary room of the community: Carla writes, Bruno reads.
      await dizer(carla!, pai, "carla-proj-0001", "agora-e-de-todos", "projecto")
      await ate(() => linha(bruno!, pai, "agora-e-de-todos") !== undefined, "o Bruno lê a Carla na sala aberta", 30_000)
    },
    180_000,
  )

  it(
    "quem entra na comunidade depois da abertura recebe as linhas, verificadas contra a sala, sem duplicados",
    async () => {
      const [ana, bruno, dario] = await contasDeTeste(servidor, ["Ana", "Bruno", "Dario"])
      abertas.push(ana!, bruno!, dario!)
      const pai = await canalComTodos(servidor, ana!, [bruno!])
      await ana!.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
      await ana!.session.assignRoles(pai, bruno!.address, ["equipa"])
      await ate(() => bruno!.session.rolesFor(pai, bruno!.address).includes("equipa"), "o Bruno sabe do cargo", 30_000)
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: ["equipa"], members: [] },
        salas: [{ room: "projecto", name: "projecto-y", kind: "text", position: 100 }],
      })
      await ate(() => bruno!.session.salasPrivadas.paiDe(filho) === pai, "o Bruno está na sala", 30_000)
      await dizer(bruno!, filho, "bruno-tarde-001", "linha-do-bruno", "projecto")
      await ate(() => linha(ana!, filho, "linha-do-bruno") !== undefined, "a Ana tem a do Bruno", 30_000)
      await ana!.session.salasPrivadas.abrirSala(filho)
      await ate(() => linha(bruno!, pai, "linha-do-bruno") !== undefined, "o Bruno tem a linha na comunidade", 30_000)

      // Dario joins the community only now.
      await ana!.session.seat(pai, dario!.address)
      await ate(() => dario!.session.channels.includes(pai), "o Dario entra na comunidade", 30_000)
      await ate(() => linha(dario!, pai, "linha-do-bruno") !== undefined, "o Dario recebe as linhas da sala aberta", 60_000)
      const doBruno = linha(dario!, pai, "linha-do-bruno")!
      expect(doBruno.sender).toBe(bruno!.address)
      expect(doBruno.copiadaPor).toBeUndefined()
      expect(doBruno.copiadoDe).toBe(filho)
      // Nobody stores a line twice: not Dario, not Bruno, who already had it.
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      const contar = (conta: ContaDeTeste) =>
        conta.session.history(pai).filter((entrada) => (entrada.payload as { body?: unknown }).body === "linha-do-bruno").length
      expect(contar(dario!)).toBe(1)
      expect(contar(bruno!)).toBe(1)
      expect(contar(ana!)).toBe(1)
    },
    180_000,
  )

  it(
    "o caminho do ecrã: sala preguiçosa, acesso dado a uma pessoa, depois aberta",
    async () => {
      const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
      abertas.push(ana!, bruno!)
      const pai = await canalComTodos(servidor, ana!, [bruno!])
      const { canal: filho } = await ana!.session.salasPrivadas.criarSalaD2(pai, { room: "equipa", name: "Equipa", kind: "text", position: 100 }, { escolha: "privada" })
      await dizer(ana!, filho, "ana-ecra-000001", "linha-pelo-ecra", "equipa")
      await ana!.session.salasPrivadas.definirAcesso(filho, { roles: [], members: [bruno!.address] })
      await ate(() => bruno!.session.channels.includes(filho), "o Bruno entra", 30_000)
      // The whole history reaches the newcomer.
      await ate(() => linha(bruno!, filho, "linha-pelo-ecra") !== undefined, "o Bruno lê o que foi dito antes do acesso", 30_000)
      await ana!.session.salasPrivadas.abrirSala(filho)
      await ate(() => linha(bruno!, pai, "linha-pelo-ecra") !== undefined, "o Bruno tem a linha na comunidade depois de aberta", 30_000)
      expect(linha(bruno!, pai, "linha-pelo-ecra")?.sender).toBe(ana!.address)
    },
    120_000,
  )

  it(
    "deleted (1.4.22): the group goes from every device, and nothing of it reaches the community",
    async () => {
      const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
      abertas.push(ana!, bruno!, carla!)
      const pai = await canalComTodos(servidor, ana!, [bruno!, carla!])
      const filho = await ana!.session.criarSalaPrivada(pai, {
        acesso: { roles: [], members: [bruno!.address] },
        salas: [{ room: "cofre", name: "cofre", kind: "text", position: 100 }],
      })
      await ate(() => bruno!.session.channels.includes(filho), "o Bruno está na sala", 30_000)
      await dizer(bruno!, filho, "bruno-cofre-0001", "so-para-nos", "cofre")
      await ate(() => linha(ana!, filho, "so-para-nos") !== undefined, "a Ana tem a linha", 30_000)

      await expect(carla!.session.salasPrivadas.apagarSala(filho, "cofre")).rejects.toThrow(/not a private room/)
      await ana!.session.salasPrivadas.apagarSala(filho, "cofre")
      expect(ana!.session.channels).not.toContain(filho)
      expect(ana!.session.history(filho)).toEqual([])
      await ate(() => !bruno!.session.channels.includes(filho), "o Bruno deixa o grupo", 30_000)
      await ate(() => bruno!.session.history(filho).length === 0, "o Bruno fica sem as linhas", 30_000)
      for (const conta of [ana!, bruno!, carla!]) {
        expect(linha(conta, pai, "so-para-nos")).toBeUndefined()
        expect(conta.session.roomsOf(pai).some((sala) => sala.room === "cofre")).toBe(false)
        expect(conta.session.salasPrivadas.filhosDe(pai)).toEqual([])
      }
    },
    120_000,
  )

  it(
    "deleted: one room of a private category goes, the other keeps its group and its lines",
    async () => {
      const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
      abertas.push(ana!, bruno!)
      const pai = await canalComTodos(servidor, ana!, [bruno!])
      const filho = await ana!.session.criarSalaPrivada(pai, {
        category: "Staff",
        acesso: { roles: [], members: [bruno!.address] },
        salas: [
          { room: "um", name: "um", kind: "text", position: 1, category: "Staff" },
          { room: "dois", name: "dois", kind: "text", position: 2, category: "Staff" },
        ],
      })
      await ate(() => bruno!.session.roomsOf(filho).length === 2, "o Bruno vê as duas salas", 30_000)
      await dizer(ana!, filho, "ana-staff-00001", "fica", "um")
      await ana!.session.salasPrivadas.apagarSala(filho, "dois")
      await ate(() => bruno!.session.roomsOf(filho).map((sala) => sala.room).join() === "um", "o Bruno fica só com a outra", 30_000)
      await ate(() => linha(bruno!, filho, "fica") !== undefined, "o Bruno mantém as linhas", 30_000)
      expect(ana!.session.channels).toContain(filho)
      expect(ana!.session.closedRoomsOf(filho)).toEqual([])
    },
    120_000,
  )
})
