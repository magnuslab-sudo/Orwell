import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
// The harness server, for real, on an ephemeral port.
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
import { Session } from "@enclave/client-core"

/**
 * A private room reserved and not made yet (D2, lazy creation) takes its
 * authority from its community, like a made one (fix of 12/2026).
 *
 * Before, a reserved room had only its own, empty, permission state: whoever
 * reserved it had the `@todos` powers there and nothing else. A private polls
 * room has no message box, so no first line ever made its group, and the founder
 * saw "Quem tem o cargo certo cria votações." with no way to create one.
 *
 * For each room kind and each kind of creator (founder, `admin`, a role with
 * `gerirsalas`), the reserved room gives its creator the community's powers, and
 * the room's first act makes the group. A plain member cannot reserve one.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const corteOriginal = Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = corteOriginal
  desligarContas(abertas.splice(0))
})

afterAll(async () => {
  Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = corteOriginal
  await servidor?.fechar()
})

type Tipo = "text" | "voice" | "tickets" | "polls"
const TIPOS: readonly Tipo[] = ["text", "voice", "tickets", "polls"]

const salaDo = (tipo: Tipo, n: number) => ({
  room: `${tipo === "voice" ? "voz" : "forum"}-${tipo}-${n}`,
  name: `${tipo} ${n}`,
  kind: tipo === "voice" ? ("voice" as const) : ("text" as const),
  ...(tipo === "tickets" || tipo === "polls" ? { layout: tipo } : {}),
  position: 100 + n,
})

/** The room's first act, by kind. Voice has none here: a call needs media; its powers are checked. */
async function primeiroActo(conta: ContaDeTeste, filho: string, tipo: Tipo, room: string): Promise<void> {
  const id = `${conta.nome}-${tipo}-${Date.now()}`
  if (tipo === "text") await conta.session.send(filho, mensagemAEnviar("primeira linha", room, undefined, { id, sentAt: Date.now() }))
  if (tipo === "polls") {
    await conta.session.send(
      filho,
      mensagemAEnviar("Jantar?\n1. Sim\n2. Não", room, { poll: { question: "Jantar?", options: ["Sim", "Não"] } } as never, { id, sentAt: Date.now() }),
    )
  }
  if (tipo === "tickets") await conta.session.openTicket(filho, room, "Primeiro pedido")
}

describe("salas privadas reservadas (D2): a autoridade é a da comunidade", () => {
  it("fundador, admin e um cargo com gerirsalas: em cada tipo de sala, os poderes da comunidade e o primeiro acto faz o grupo; um membro simples não reserva", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const pai = await canalComTodos(servidor, ana!, [bruno!, carla!, dora!])
    await ana!.session.defineRole(pai, { role: "salas", name: "Salas", powers: ["gerirsalas", "votacoes", "escrever"], rank: 1 })
    await ana!.session.assignRoles(pai, bruno!.address, ["admin"])
    await ana!.session.assignRoles(pai, carla!.address, ["salas"])
    await ate(() => bruno!.session.permissoesEm(pai, bruno!.address).includes("gerirsalas"), "o Bruno sabe que é admin", 30_000)
    await ate(() => carla!.session.permissoesEm(pai, carla!.address).includes("gerirsalas"), "a Carla sabe do cargo", 30_000)

    let n = 0
    for (const criador of [ana!, bruno!, carla!]) {
      for (const tipo of TIPOS) {
        const sala = salaDo(tipo, n++)
        const quem = `${criador.nome}/${tipo}`
        const { canal: filho, privada } = await criador.session.salasPrivadas.criarSalaD2(pai, sala, { escolha: "privada" })
        expect(privada, quem).toBe(true)
        expect(criador.session.salasPrivadas.eAdiado(filho), quem).toBe(true)
        // Reserved: the community's powers, the same as in the community itself.
        const noPai = [...criador.session.permissoesEm(pai, criador.address)].sort()
        expect([...criador.session.permissoesEm(filho, criador.address)].sort(), quem).toEqual(noPai)
        expect(criador.session.mayCreatePoll(filho), quem).toBe(criador.session.mayCreatePoll(pai))
        if (tipo === "voice") {
          expect(criador.session.permissoesEm(filho, criador.address, sala.room), quem).toEqual(expect.arrayContaining(["ligar", "falar"]))
          continue
        }
        // The first act goes out and makes the group.
        await primeiroActo(criador, filho, tipo, sala.room)
        expect(criador.session.salasPrivadas.eAdiado(filho), quem).toBe(false)
        expect(criador.session.roomsOf(filho).find((s) => s.room === sala.room)?.layout, quem).toBe(sala.layout)
      }
    }

    // A plain member does not reserve a private room, and holds no reserved one.
    await expect(dora!.session.salasPrivadas.criarSalaD2(pai, salaDo("polls", n++), { escolha: "privada" })).rejects.toThrow(
      "you may not manage this private room",
    )
  }, 300_000)
  it("um gestor (gerirsalas, não fundador nem admin) cria salas privadas de texto e de votações: o fundador e os admins entram sem ajuda de ninguém, e o gestor guarda o acesso sem Erro 397", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const pai = await canalComTodos(servidor, ana!, [bruno!, carla!, dora!])
    await ana!.session.defineRole(pai, { role: "gestor", name: "Gestor", powers: ["renomear", "gerirsalas", "votacoes"], rank: 1 })
    await ana!.session.assignRoles(pai, bruno!.address, ["admin"])
    await ana!.session.assignRoles(pai, carla!.address, ["gestor"])
    await ate(() => carla!.session.permissoesEm(pai, carla!.address).includes("gerirsalas"), "a Carla sabe do cargo", 30_000)
    await ate(() => carla!.session.rolesFor(pai, bruno!.address).includes("admin"), "a Carla sabe que o Bruno é admin", 30_000)

    for (const tipo of ["text", "polls"] as const) {
      const sala = salaDo(tipo, 90)
      const { canal: filho } = await carla!.session.salasPrivadas.criarSalaD2(pai, sala, { escolha: "privada" })
      // The creator is entitled to its own room: it is on the access list.
      expect(carla!.session.salasPrivadas.acessoDe(filho)?.members, tipo).toContain(carla!.address)
      await primeiroActo(carla!, filho, tipo, sala.room)
      // The founder and the admin are seated by the creator, with nobody else's help.
      for (const quem of [ana!, bruno!]) {
        await ate(() => quem.session.channels.includes(filho), `${quem.nome} entra na sala privada ${tipo} da Carla`, 60_000)
        await ate(() => quem.session.roomsOf(filho).some((s) => s.room === sala.room), `${quem.nome} conhece a sala ${tipo}`, 60_000)
        expect(quem.session.roomsOf(filho).find((s) => s.room === sala.room)?.layout, `${quem.nome}/${tipo}`).toBe(sala.layout)
        if (tipo === "polls") {
          // The room's history reaches whoever is seated after it: the poll, as a poll.
          await ate(
            () => quem.session.history(filho).some((e) => e.payload.t === "message" && (e.payload as { poll?: unknown }).poll !== undefined),
            `${quem.nome} recebe a votação da Carla`,
            60_000,
          )
        }
      }
      // A plain member is not seated.
      expect(dora!.session.channels, tipo).not.toContain(filho)
      // The manager saves the access sheet (adds Dora): no refusal (Erro 397 before), and Dora enters.
      await carla!.session.salasPrivadas.definirAcesso(filho, { roles: [], members: [carla!.address, dora!.address] })
      await ate(() => dora!.session.channels.includes(filho), `a Dora entra na sala ${tipo}`, 60_000)
    }
    // A plain member still cannot make a private room.
    await expect(dora!.session.salasPrivadas.criarSalaD2(pai, salaDo("polls", 99), { escolha: "privada" })).rejects.toThrow("you may not manage this private room")
  }, 300_000)
  it("reparação: uma sala privada feita por um gestor na 1.4.9 (sem o fundador) recebe o fundador e os admins quando o gestor actualiza, e o gestor fica", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const pai = await canalComTodos(servidor, ana!, [bruno!, carla!, dora!])
    await ana!.session.defineRole(pai, { role: "gestor", name: "Gestor", powers: ["gerirsalas", "votacoes"], rank: 1 })
    await ana!.session.assignRoles(pai, bruno!.address, ["admin"])
    await ana!.session.assignRoles(pai, carla!.address, ["gestor"])
    await ate(() => carla!.session.permissoesEm(pai, carla!.address).includes("gerirsalas"), "a Carla sabe do cargo", 30_000)
    await ate(() => carla!.session.rolesFor(pai, bruno!.address).includes("admin"), "a Carla sabe que o Bruno é admin", 30_000)

    // Carla plays a 1.4.9 client: the room is born without her on the list, and nobody else is seated.
    // 1.4.9 also let only an entitled member act: Carla's device made no plan for the room.
    carla!.session.salasPrivadas.acessoDeCriacao = (_estado, _criador, acesso) => acesso
    carla!.session.salasPrivadas.plano = async () => null
    const filho = await carla!.session.salasPrivadas.criar(pai, {
      acesso: { roles: [], members: [] },
      salas: [{ room: "forum-votos-149", name: "votos", kind: "text", layout: "polls", position: 100 }],
    })
    await primeiroActo(carla!, filho, "polls", "forum-votos-149")
    await new Promise((r) => setTimeout(r, 8_000))
    expect(ana!.session.channels, "1.4.9: o fundador fica de fora").not.toContain(filho)
    expect(carla!.session.salasPrivadas.acessoDe(filho)?.members ?? []).not.toContain(carla!.address)

    // Carla updates (a reload on this version): on start, she seats the founder and the admin.
    carla!.session.disconnect()
    const nova = await recarregar(carla!)
    nova.session.loadIdentity()
    await nova.session.connect()
    abertas.push(nova)
    for (const quem of [ana!, bruno!]) {
      await ate(() => quem.session.channels.includes(filho), `${quem.nome} entra na sala da Carla depois da actualização`, 90_000)
      await ate(() => quem.session.roomsOf(filho).some((sala) => sala.room === "forum-votos-149"), `${quem.nome} conhece a sala`, 60_000)
    }
    // The founder's device names the creator on the list before applying the plan: Carla stays.
    await ate(() => (ana!.session.salasPrivadas.acessoDe(filho)?.members ?? []).includes(carla!.address), "a Carla passa a estar na lista", 60_000)
    await new Promise((r) => setTimeout(r, 8_000))
    expect(nova.session.channels, "a Carla nunca sai da sala que fez").toContain(filho)
    expect(ana!.session.membersOf(filho).map(String)).toContain(carla!.address)
    expect(dora!.session.channels).not.toContain(filho)
    // New lines reach everyone in it.
    await ana!.session.send(filho, mensagemAEnviar("depois da reparacao", "forum-votos-149", undefined, { id: "ana-reparada-0001", sentAt: Date.now() }))
    await ate(() => nova.session.history(filho).some((e) => (e.payload as { body?: unknown }).body === "depois da reparacao"), "a Carla lê o fundador", 60_000)
  }, 300_000)
})
