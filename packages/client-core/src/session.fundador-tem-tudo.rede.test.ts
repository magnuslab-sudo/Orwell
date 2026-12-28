import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { CARGO_TODOS, POWERS, type Power } from "@enclave/protocol"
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
 * The founder, by definition, has every permission (12/2026). An invariant.
 *
 * In every room kind (text, voice, tickets, polls, feed), open and private, a private one
 * reserved (D2, no group yet) and made, in a category whose overrides deny `@todos`
 * and a role everything, in a room with the same overrides, and again after a
 * reload: every power check of the core answers yes for the founder.
 *
 * The gates are ENUMERATED from `Session.prototype` (every `may*`): a new gate
 * that this test does not cover fails it, in `cobertos`. Each gate is asked in the
 * scope its callers use: a room gate in every room (the private room's own
 * channel included), a community gate in the community. The founder's own feed
 * is asked too.
 *
 * The 1.4.9 bug this locks: in a reserved private room the founder had only the
 * `@todos` powers, so a private polls room never offered "Nova votação".
 */

let servidor: ServidorDeTeste
const abertas: Pick<ContaDeTeste, "session">[] = []
const corteOriginal = Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = corteOriginal
  for (const conta of abertas.splice(0)) conta.session.disconnect()
})

afterAll(async () => {
  Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = corteOriginal
  await servidor?.fechar()
})

/**
 * Every power denied, as far as one override can say it (the schema takes 32 names): what a
 * hostile override of `@todos` and of a role looks like. The one left out is the last of the list.
 */
const NEGA_TUDO = (role: string) => ({ role, allow: [], deny: POWERS.slice(0, 32) })

/** Where a gate is asked. `room` absent: the community gate. */
interface Lugar {
  rotulo: string
  canal: string
  room: string
  ticket?: string | undefined
}

type Gate = (s: Session, l: Lugar, outro: string) => boolean

/**
 * Every `may*` of the session, and how to ask it. Room gates take the room's channel
 * (a private room's own channel). `mayBanFromCommonRoom` is the public common room's
 * own gate: the founder of an MLS community is asked `mayBan`, which hands it there.
 */
const DE_SALA: Record<string, Gate> = {
  may: (s, l) => POWERS.every((p) => s.may(l.canal, p, l.room)),
  mayWrite: (s, l) => s.mayWrite(l.canal, l.room),
  mayTransmit: (s, l) => s.mayTransmit(l.canal, l.room),
  mayCreatePoll: (s, l) => s.mayCreatePoll(l.canal),
  mayPin: (s, l) => s.mayPin(l.canal),
  mayModerate: (s, l) => s.mayModerate(l.canal),
  mayMoveIn: (s, l) => s.mayMoveIn(l.canal, undefined, l.room),
  maySetSobreposicoes: (s, l) => s.maySetSobreposicoes(l.canal, { sala: l.room }),
  mayDecideTicket: (s, l) => l.ticket === undefined || s.mayDecideTicket(l.canal, l.room, l.ticket),
  mayEditChannel: (s, l) => s.mayEditChannel(l.canal),
  // Delete someone else's post in a feed room (1.4.14): no target is "anyone's post here".
  mayDeletePost: (s, l) => s.mayDeletePost(l.canal, l.room),
}
const DA_COMUNIDADE: Record<string, Gate> = {
  mayDeleteChannel: (s, l) => s.mayDeleteChannel(l.canal),
  mayManageRoles: (s, l) => s.mayManageRoles(l.canal),
  mayManageRole: (s, l) => s.mayManageRole(l.canal, "comum"),
  mayManageBans: (s, l) => s.mayManageBans(l.canal),
  mayBan: (s, l, outro) => s.mayBan(l.canal, outro),
  mayExpel: (s, l, outro) => s.mayExpel(l.canal) && s.mayExpel(l.canal, outro),
}
const SO_NA_SALA_PUBLICA = ["mayBanFromCommonRoom"]

/** The `may*` gates the session has today, read from the class. */
const gatesDaSessao = (): string[] =>
  Object.getOwnPropertyNames(Session.prototype).filter((nome) => /^may([A-Z]|$)/.test(nome) && typeof (Session.prototype as unknown as Record<string, unknown>)[nome] === "function")

/** The gates the founder fails at this place, by name (an empty list is the invariant). */
function recusas(s: Session, eu: string, l: Lugar, outro: string, gates: Record<string, Gate>): string[] {
  const falhas: string[] = []
  const todos = [...s.permissoesEm(l.canal, eu, l.room)].sort()
  if (todos.join() !== [...POWERS].sort().join()) {
    falhas.push(`${l.rotulo}: permissoesEm sem ${POWERS.filter((p) => !todos.includes(p as Power)).join(",")}`)
  }
  for (const [nome, gate] of Object.entries(gates)) if (!gate(s, l, outro)) falhas.push(`${l.rotulo}: ${nome}`)
  return falhas
}

type Tipo = "text" | "voice" | "tickets" | "polls" | "feed"
const TIPOS: readonly Tipo[] = ["text", "voice", "tickets", "polls", "feed"]
const salaDo = (tipo: Tipo, sufixo: string, category?: string) => ({
  room: `${tipo === "voice" ? "voz" : "forum"}-${tipo}-${sufixo}`,
  name: `${tipo} ${sufixo}`,
  kind: tipo === "voice" ? ("voice" as const) : ("text" as const),
  ...(tipo === "tickets" || tipo === "polls" || tipo === "feed" ? { layout: tipo } : {}),
  ...(category !== undefined ? { category } : {}),
})

describe("o fundador tem todas as permissões, em todo o lado", () => {
  it("todo o gate do core diz sim ao fundador: cada tipo de sala, aberta e privada (reservada e feita), sobreposições que negam, e depois de recarregar", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    // The enumeration first: a gate nobody classified fails here, before anything runs.
    const classificados = new Set([...Object.keys(DE_SALA), ...Object.keys(DA_COMUNIDADE), ...SO_NA_SALA_PUBLICA])
    expect(gatesDaSessao().filter((nome) => !classificados.has(nome)), "gates sem cobertura do fundador").toEqual([])

    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const s = ana!.session
    const pai = await canalComTodos(servidor, ana!, [bruno!])
    // A role, given to Bruno, and a category whose overrides deny @todos and that role everything.
    await s.defineRole(pai, { role: "comum", name: "Comum", powers: ["escrever"], rank: 1 })
    await s.assignRoles(pai, bruno!.address, ["comum"])
    await s.upsertCategory(pai, { category: "Fechada" })
    await s.setSobreposicoes(pai, { categoria: "Fechada" }, [NEGA_TUDO(CARGO_TODOS), NEGA_TUDO("comum")])

    const lugares: Lugar[] = [{ rotulo: "comunidade/omissão", canal: pai, room: "" }]
    for (const tipo of TIPOS) {
      // Open, open in the denying category, open with the same overrides on the room itself.
      for (const [sufixo, categoria] of [["aberta", undefined], ["na-fechada", "Fechada"], ["negada", undefined]] as const) {
        const sala = salaDo(tipo, sufixo, categoria)
        await s.upsertRoom(pai, sala)
        if (sufixo === "negada") await s.setSobreposicoes(pai, { sala: sala.room }, [NEGA_TUDO(CARGO_TODOS), NEGA_TUDO("comum")])
        lugares.push({ rotulo: `${tipo}/${sufixo}`, canal: pai, room: sala.room })
      }
      // Private: one stays reserved, one is made by its first act.
      const reservada = salaDo(tipo, "privada-reservada")
      const { canal: filhoReservado } = await s.salasPrivadas.criarSalaD2(pai, reservada, { escolha: "privada" })
      expect(s.salasPrivadas.eAdiado(filhoReservado)).toBe(true)
      lugares.push({ rotulo: `${tipo}/privada-reservada`, canal: filhoReservado, room: reservada.room })
      const feita = salaDo(tipo, "privada-feita")
      const { canal: filhoFeito } = await s.salasPrivadas.criarSalaD2(pai, feita, { escolha: "privada" })
      await s.salasPrivadas.materializar(filhoFeito)
      expect(s.salasPrivadas.eAdiado(filhoFeito)).toBe(false)
      await s.setSobreposicoes(filhoFeito, { sala: feita.room }, [NEGA_TUDO(CARGO_TODOS)])
      lugares.push({ rotulo: `${tipo}/privada-feita`, canal: filhoFeito, room: feita.room })
    }
    // A ticket Bruno opens, for `mayDecideTicket` (atender) on someone else's ticket.
    const salaDosPedidos = lugares.find((l) => l.rotulo === "tickets/aberta")!
    const ticket = await bruno!.session.openTicket(pai, salaDosPedidos.room, "Um pedido do Bruno")
    await ate(() => s.ticketsOf(pai, salaDosPedidos.room).some((t) => t.id === ticket), "a Ana vê o pedido do Bruno", 30_000)
    salaDosPedidos.ticket = ticket
    await ate(() => bruno!.session.roomsOf(pai).some((sala) => sala.room === "forum-polls-negada"), "o estado chegou ao Bruno", 30_000)

    // The feed is "present" only once its group is held (a test account may have none).
    const doMural = s.muralDe(ana!.address)
    const mural = doMural !== null && s.channels.includes(doMural) ? doMural : null
    console.log(`mural da Ana: ${mural ?? "nenhum"}`)
    const verificar = (sessao: Session, quando: string): string[] => [
      ...lugares.flatMap((l) => recusas(sessao, ana!.address, l, bruno!.address, DE_SALA)),
      ...recusas(sessao, ana!.address, lugares[0]!, bruno!.address, DA_COMUNIDADE),
      // Her own feed, when the account has one: she posts polls there.
      ...(mural === null || sessao.mayCreatePoll(mural) ? [] : ["mural: mayCreatePoll"]),
    ].map((falha) => `${quando} ${falha}`)

    expect(verificar(s, "ao vivo")).toEqual([])

    // What the gate offers, the action does: the founder sets the overrides of a room still
    // reserved (the first act makes its group, as a first message does).
    const { canal: aSobrepor } = await s.salasPrivadas.criarSalaD2(pai, salaDo("polls", "sobrepor"), { escolha: "privada" })
    expect(s.maySetSobreposicoes(aSobrepor, { sala: "forum-polls-sobrepor" })).toBe(true)
    await s.setSobreposicoes(aSobrepor, { sala: "forum-polls-sobrepor" }, [NEGA_TUDO(CARGO_TODOS)])
    expect(s.salasPrivadas.eAdiado(aSobrepor)).toBe(false)
    await ate(() => s.sobreposicoesDe(aSobrepor, { sala: "forum-polls-sobrepor" }).length === 1, "as sobreposições ficam na sala", 30_000)

    // After a reload: the same answers from the vault.
    s.disconnect()
    const outra = await recarregar(ana!)
    outra.session.loadIdentity()
    await outra.session.connect()
    abertas.push(outra)
    await ate(() => outra.session.roomsOf(pai).some((sala) => sala.room === "forum-polls-negada"), "a Ana recarregada tem as salas", 30_000)
    expect(verificar(outra.session, "recarregada")).toEqual([])
  }, 300_000)

  it("um membro simples não tem os gates de gestão (o teste distingue)", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const pai = await canalComTodos(servidor, ana!, [bruno!])
    const l: Lugar = { rotulo: "comunidade", canal: pai, room: "" }
    expect(recusas(bruno!.session, bruno!.address, l, ana!.address, DA_COMUNIDADE).length).toBeGreaterThan(0)
    expect(recusas(bruno!.session, bruno!.address, l, ana!.address, DE_SALA).length).toBeGreaterThan(0)
  }, 120_000)
})
