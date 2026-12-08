import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Tickets in a normal (MLS) community, between real clients (12/2026).
 *
 * Reported on production 1.4.8: an admin cannot open a ticket, the app says
 * "not a member of this channel" (Erro 301). The public Orwell community has its
 * own proof (`session.sala-publica-145.rede.test.ts`); this is the private
 * community: a Tickets room open to all, and a Tickets room made private.
 */

let servidor: ServidorDeTeste
let contas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(contas)
  contas = []
})

afterAll(async () => {
  await servidor?.fechar()
})

const SALA = { room: "t-suporte", name: "suporte", category: "", kind: "text" as const, position: 1, layout: "tickets" }

describe("tickets numa comunidade normal", { timeout: 120_000 }, () => {
  it("a fundadora e um admin que entrou depois abrem tickets na sala de tickets", async () => {
    contas = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(servidor, ana, [])
    await ana.session.upsertRoom(canal, SALA)
    await ana.session.seat(canal, bruno.address)
    await ate(() => bruno.session.channels.includes(canal), "Bruno entra")
    await ana.session.assignRoles(canal, bruno.address, ["admin"])
    await ate(() => bruno.session.roomsOf(canal).some((sala) => sala.room === SALA.room), "Bruno vê a sala de tickets", 30_000)

    const daAna = await ana.session.openTicket(canal, SALA.room, "Da fundadora")
    const doBruno = await bruno.session.openTicket(canal, SALA.room, "Do admin")
    await ate(() => ana.session.ticketsOf(canal, SALA.room).some((t) => t.id === doBruno), "Ana vê o ticket do Bruno", 30_000)
    await ate(() => bruno.session.ticketsOf(canal, SALA.room).some((t) => t.id === daAna), "Bruno vê o ticket da Ana", 30_000)
  })

  it("numa sala de tickets privada, a primeira coisa que se faz pode ser abrir um ticket", async () => {
    contas = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(servidor, ana, [bruno])
    await ana.session.defineRole(canal, { role: "equipa", name: "Equipa", powers: [] })
    await ana.session.assignRoles(canal, bruno.address, ["equipa"])
    await ate(() => bruno.session.rolesFor(canal, bruno.address).includes("equipa"), "Bruno sabe do cargo", 30_000)
    // As the app makes it: the room is reserved, and its group is made at the first act in it (D2).
    const { canal: filho, privada } = await ana.session.salasPrivadas.criarSalaD2(canal, SALA, { escolha: "privada", cargos: ["equipa"] })
    expect(privada).toBe(true)
    // The reserved room keeps its layout: it is a ticket room on the founder's screen.
    expect(ana.session.salasPrivadas.adiadosDe(canal).flatMap((r) => r.salas).find((s) => s.room === SALA.room)).toMatchObject({ layout: "tickets" })

    const id = await ana.session.openTicket(filho, SALA.room, "Primeiro ticket")
    await ate(() => ana.session.ticketsOf(filho, SALA.room).some((t) => t.id === id), "Ana vê o ticket")
    await ate(() => bruno.session.channels.includes(filho), "Bruno entra na sala privada", 60_000)
    await ate(() => bruno.session.ticketsOf(filho, SALA.room).some((t) => t.id === id), "Bruno vê o ticket", 60_000)
    expect(bruno.session.roomsOf(filho).find((s) => s.room === SALA.room)?.layout).toBe("tickets")
  })
})
