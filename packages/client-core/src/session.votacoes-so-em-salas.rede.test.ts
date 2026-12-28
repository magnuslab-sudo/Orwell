import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
// The harness server, for real, on an ephemeral port.
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
// From `dist`, like the harness sessions: the same `Session` class, so the statics below reach them.
import { Session } from "@enclave/client-core"

/**
 * Polls only in polls rooms, and comments under each poll, between real clients (12/2026).
 *
 * Ana founds the channel with a polls room and a text room. A poll goes into the
 * polls room and reaches everyone as a poll; this app refuses one anywhere else.
 * An altered client's poll in the text room reaches the others as its body, and a
 * role given later does not turn it back into a poll: the room decides, not a role.
 * Before the cut, an old poll in a text room keeps its card.
 *
 * A comment is a reply to the poll in the polls room (`replyTo`), end to end
 * encrypted like any message; a reply to a comment threads under it. A moderator
 * deletes a comment, and it leaves for everyone.
 *
 * The real server stamps today's minute, and today is before the release-day cut
 * (`POLLS_ONLY_IN_POLLS_ROOMS_SINCE_MINUTE`): the test moves it and puts it back.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const corteOriginal = Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO
const corteDoPoderOriginal = Session.VOTACOES_JULGADAS_DESDE_MINUTO

beforeAll(async () => {
  servidor = await levantarServidor()
  Session.VOTACOES_JULGADAS_DESDE_MINUTO = 0
}, 30_000)

afterEach(() => {
  Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = corteOriginal
  desligarContas(abertas.splice(0))
})

afterAll(async () => {
  Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = corteOriginal
  Session.VOTACOES_JULGADAS_DESDE_MINUTO = corteDoPoderOriginal
  await servidor?.fechar()
})

const votacao = (id: string, pergunta: string, room?: string) =>
  mensagemAEnviar(`${pergunta}\n1. Sim\n2. Não`, room, { poll: { question: pergunta, options: ["Sim", "Não"] } } as never, {
    id,
    sentAt: Date.now(),
  })

const comentario = (id: string, texto: string, room: string, replyTo: string) => mensagemAEnviar(texto, room, { replyTo }, { id, sentAt: Date.now() })

/** Message `id` as this account's interface reads it, or `undefined`. */
const noEcra = (conta: ContaDeTeste, canal: string, id: string) =>
  conta.session.history(canal).find((entrada) => entrada.payload.t === "message" && entrada.payload["id"] === id)

const apagada = (conta: ContaDeTeste, canal: string, id: string): boolean =>
  conta.session.history(canal).some((entrada) => entrada.payload.t === "redact" && entrada.payload["target"] === id)

async function comunidade(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; carla: ContaDeTeste; canal: string }> {
  const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
  abertas.push(ana!, bruno!, carla!)
  const canal = await canalComTodos(servidor, ana!, [bruno!, carla!])
  await ana!.session.upsertRoom(canal, { room: "votos", name: "Votações", layout: "polls" })
  await ana!.session.upsertRoom(canal, { room: "geral", name: "Geral" })
  for (const conta of [bruno!, carla!]) {
    await ate(() => conta.session.roomsOf(canal).some((sala) => sala.room === "votos" && sala.layout === "polls"), `${conta.nome} conhece a sala de votações`, 30_000)
  }
  return { ana: ana!, bruno: bruno!, carla: carla!, canal }
}

describe("votações só em salas de votações, entre clientes reais", () => {
  it("a votação vai para a sala de votações; noutra sala a app recusa, e a forjada chega como texto", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const { ana, bruno, carla, canal } = await comunidade()

    await ana.session.send(canal, votacao("ana-sala-01", "Jantar na sexta?", "votos"))
    for (const conta of [bruno, carla]) {
      await ate(() => noEcra(conta, canal, "ana-sala-01") !== undefined, `${conta.nome} recebe a votação da sala`, 30_000)
      expect(noEcra(conta, canal, "ana-sala-01")?.payload["poll"]).toMatchObject({ question: "Jantar na sexta?" })
    }

    // This app refuses a poll in a text room and in the default room.
    await expect(ana.session.send(canal, votacao("ana-geral-01", "Aqui?", "geral"))).rejects.toThrow("a poll goes only in a polls room")
    await expect(ana.session.send(canal, votacao("ana-omissao-01", "E aqui?"))).rejects.toThrow("a poll goes only in a polls room")

    // An altered client skips the gate: the receivers read the body.
    ana.session.roomRefusal = () => null
    await ana.session.send(canal, votacao("ana-forjada-01", "Quem manda?", "geral"))
    for (const conta of [bruno, carla]) {
      await ate(() => noEcra(conta, canal, "ana-forjada-01") !== undefined, `${conta.nome} recebe a mensagem forjada`, 30_000)
      const linha = noEcra(conta, canal, "ana-forjada-01")
      expect(linha?.payload["poll"]).toBeUndefined()
      expect(linha?.payload["body"]).toBe("Quem manda?\n1. Sim\n2. Não")
    }
  }, 300_000)

  it("um cargo dado depois não faz da votação fora da sala uma votação: decide a sala", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const { ana, bruno, carla, canal } = await comunidade()
    // Carla has no power and her altered client posts a poll in the text room.
    carla.session.roomRefusal = () => null
    carla.session.mayCreatePoll = () => true
    await carla.session.send(canal, votacao("carla-forjada-01", "Posso?", "geral"))
    await ate(() => noEcra(bruno, canal, "carla-forjada-01") !== undefined, "o Bruno recebe a mensagem da Carla", 30_000)
    expect(noEcra(bruno, canal, "carla-forjada-01")?.payload["poll"]).toBeUndefined()

    // Ana gives Carla the power: the polls that waited for a role are judged again, this one stays text.
    await ana.session.defineRole(canal, { role: "sondagens", name: "Sondagens", powers: ["votacoes"], rank: 1 })
    await ana.session.assignRoles(canal, carla.address, ["sondagens"])
    await ate(() => bruno.session.mayCreatePoll(canal, carla.address), "o Bruno sabe do cargo da Carla", 30_000)
    // And a poll she now posts in the polls room is a poll, as the control.
    await carla.session.send(canal, votacao("carla-sala-01", "Agora sim?", "votos"))
    await ate(() => noEcra(bruno, canal, "carla-sala-01") !== undefined, "o Bruno recebe a votação da Carla na sala", 30_000)
    expect(noEcra(bruno, canal, "carla-sala-01")?.payload["poll"]).toMatchObject({ question: "Agora sim?" })
    expect(noEcra(bruno, canal, "carla-forjada-01")?.payload["poll"]).toBeUndefined()
  }, 300_000)

  it("antes do corte, uma votação antiga numa sala de texto fica com o cartão (nada se perde)", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = Number.MAX_SAFE_INTEGER
    const { ana, bruno, canal } = await comunidade()
    // An older app had no gate: played by skipping this one's.
    ana.session.roomRefusal = () => null
    await ana.session.send(canal, votacao("ana-antiga-01", "Antes do corte?", "geral"))
    await ate(() => noEcra(bruno, canal, "ana-antiga-01") !== undefined, "o Bruno recebe a votação antiga", 30_000)
    expect(noEcra(bruno, canal, "ana-antiga-01")?.payload["poll"]).toMatchObject({ question: "Antes do corte?" })
  }, 300_000)

  it("comentários: resposta à votação, resposta ao comentário, e a moderação apaga um comentário para todos", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const { ana, bruno, carla, canal } = await comunidade()
    await ana.session.send(canal, votacao("ana-sala-02", "Pizza ou sushi?", "votos"))
    await ate(() => noEcra(bruno, canal, "ana-sala-02") !== undefined && noEcra(carla, canal, "ana-sala-02") !== undefined, "todos têm a votação", 30_000)

    await bruno.session.send(canal, comentario("bruno-com-01", "Pizza, claro.", "votos", "ana-sala-02"))
    await ate(() => noEcra(carla, canal, "bruno-com-01") !== undefined, "a Carla recebe o comentário do Bruno", 30_000)
    expect(noEcra(carla, canal, "bruno-com-01")?.payload).toMatchObject({ body: "Pizza, claro.", replyTo: "ana-sala-02", room: "votos" })

    await carla.session.send(canal, comentario("carla-com-01", "Sushi é melhor.", "votos", "bruno-com-01"))
    for (const conta of [ana, bruno]) {
      await ate(() => noEcra(conta, canal, "carla-com-01") !== undefined, `${conta.nome} recebe a resposta da Carla`, 30_000)
      expect(noEcra(conta, canal, "carla-com-01")?.payload).toMatchObject({ replyTo: "bruno-com-01", room: "votos" })
    }

    // Ana founded the channel, so she moderates: she deletes Carla's comment, and it leaves for everyone.
    expect(ana.session.mayModerate(canal)).toBe(true)
    await ana.session.deleteMessage(canal, "carla-com-01")
    for (const conta of [bruno, carla]) {
      await ate(() => apagada(conta, canal, "carla-com-01"), `${conta.nome} recebe a lápide do comentário`, 30_000)
    }
    // Bruno, without the power, does not delete Carla's other comment for anyone.
    expect(bruno.session.mayModerate(canal)).toBe(false)
  }, 300_000)

  it("a disposição da sala só muda com o poder de gerir salas: uma forjada fica de fora, sem dividir o estado", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const { ana, bruno, carla, canal } = await comunidade()
    const meta = (room: string, name: string, layout: string | undefined, quando: number) => ({
      t: "channel.meta",
      room,
      name,
      category: "",
      kind: "text",
      ...(layout ? { layout } : {}),
      position: 0,
      closed: false,
      removed: false,
      updatedAt: quando,
    })
    const disposicao = (conta: ContaDeTeste, room: string) => conta.session.roomsOf(canal).find((sala) => sala.room === room)?.layout
    expect(carla.session.may(canal, "gerirsalas")).toBe(false)

    // Carla (no power) forges: the text room becomes a polls room, and the polls room loses its layout.
    await carla.session.send(canal, meta("geral", "Geral forjada", "polls", Date.now() + 60_000) as never)
    await carla.session.send(canal, meta("votos", "Votações forjadas", undefined, Date.now() + 60_000) as never)
    await carla.session.send(canal, { t: "message", id: "carla-depois-01", sentAt: Date.now(), body: "depois", attachments: [], links: [], mentions: [], room: "geral" } as never)
    for (const conta of [ana, bruno]) {
      await ate(() => noEcra(conta, canal, "carla-depois-01") !== undefined, `${conta.nome} ouve a Carla depois das declarações forjadas`, 30_000)
      // Nothing of the declaration counts (1.4.20): a room is changed only by who may arrange it.
      expect(conta.session.roomsOf(canal).some((sala) => sala.name.includes("forjad"))).toBe(false)
      expect(disposicao(conta, "geral")).toBeUndefined()
      expect(disposicao(conta, "votos")).toBe("polls")
    }
    // So her poll in the text room is still out of place, and the polls room still takes polls.
    carla.session.roomRefusal = () => null
    carla.session.mayCreatePoll = () => true
    await carla.session.send(canal, votacao("carla-geral-02", "Agora é sala de votações?", "geral"))
    await ate(() => noEcra(bruno, canal, "carla-geral-02") !== undefined, "o Bruno recebe a mensagem da Carla", 30_000)
    expect(noEcra(bruno, canal, "carla-geral-02")?.payload["poll"]).toBeUndefined()

    // Ana, with the power, changes it: it holds for everyone.
    await ana.session.upsertRoom(canal, { room: "geral", name: "Geral", layout: "polls" })
    for (const conta of [bruno, carla]) await ate(() => disposicao(conta, "geral") === "polls", `${conta.nome} recebe a disposição da Ana`, 30_000)
  }, 300_000)
  it("o fundador cria uma votação numa sala de votações privada ainda reservada (sem grupo), e ela chega a quem tem acesso", async () => {
    Session.VOTACOES_SO_EM_SALAS_DESDE_MINUTO = 0
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const pai = await canalComTodos(servidor, ana!, [bruno!])
    // "Nova sala" with "Votações" and "Sala privada" on: reserved, no group yet (D2).
    const { canal: filho, privada } = await ana!.session.salasPrivadas.criarSalaD2(
      pai,
      { room: "votos", name: "Votações", kind: "text", layout: "polls", position: 100 },
      { escolha: "privada" },
    )
    expect(privada).toBe(true)
    expect(ana!.session.salasPrivadas.eAdiado(filho)).toBe(true)
    // The founder's powers in the reserved room are the community's: she may create polls there.
    expect(ana!.session.permissoesEm(filho, ana!.address)).toEqual(expect.arrayContaining(["votacoes", "gerirsalas"]))
    expect(ana!.session.mayCreatePoll(filho)).toBe(true)
    // The poll is the room's first line: it makes the group, and goes into the polls room.
    await ana!.session.send(filho, votacao("ana-privada-01", "Jantar na sexta?", "votos"))
    expect(ana!.session.salasPrivadas.eAdiado(filho)).toBe(false)
    expect(noEcra(ana!, filho, "ana-privada-01")?.payload["poll"]).toMatchObject({ question: "Jantar na sexta?" })
    // Bruno is given access: he receives the room and the poll, as a poll.
    await ana!.session.salasPrivadas.definirAcesso(filho, { roles: [], members: [bruno!.address] })
    await ate(() => noEcra(bruno!, filho, "ana-privada-01") !== undefined, "o Bruno recebe a votação da sala privada", 60_000)
    expect(bruno!.session.roomsOf(filho).find((sala) => sala.room === "votos")?.layout).toBe("polls")
    expect(noEcra(bruno!, filho, "ana-privada-01")?.payload["poll"]).toMatchObject({ question: "Jantar na sexta?" })
  }, 300_000)
})
