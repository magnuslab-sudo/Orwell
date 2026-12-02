import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
  levantarServidor,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { entradasDoCanal, type Session } from "@enclave/client-core"

/**
 * Characterization of the event log and its read side (D9 split, stage E10).
 *
 * Each payload kind the log records is sent by Ana, received by Bruno, drained
 * to his vault, and read back through the public read side. The same reads on a
 * reload of Bruno's disk give the same answer. A repeat of channel state already
 * held is counted (`estatisticasDoEstado.repetidos`) and changes no read. These
 * tests pass on the code before the move and must stay green after it.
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

/** Everything the read side answers for one channel, in a form `toEqual` can compare. */
function leitura(session: Pick<Session, "history" | "reaccoesGuardadas" | "roomsOf" | "categoriesOf" | "rolesOf" | "rolesFor" | "spaceMeta" | "nicknamesOf" | "pinnedOf" | "founderOf" | "temConversaArquivada" | "directorySnapshot">, canal: string, contas: readonly string[]) {
  const directorio = session.directorySnapshot()
  return {
    historia: session.history(canal).map((e) => ({ seq: e.seq, sender: e.sender, payload: e.payload })),
    reaccoes: session.reaccoesGuardadas(canal).map((e) => ({ sender: e.sender, payload: e.payload })),
    salas: session.roomsOf(canal),
    categorias: session.categoriesOf(canal),
    cargos: session.rolesOf(canal),
    atribuidos: Object.fromEntries(contas.map((conta) => [conta, session.rolesFor(canal, conta)])),
    letreiro: session.spaceMeta(canal),
    apelidos: session.nicknamesOf(canal),
    fixadas: session.pinnedOf(canal, "avisos"),
    fundador: session.founderOf(canal),
    arquivada: session.temConversaArquivada(canal),
    nomes: Object.fromEntries(contas.map((conta) => [conta, directorio[conta]?.payload["displayName"] ?? null])),
  }
}

describe("o registo e a leitura (E10)", () => {
  it("cada tipo recebido, drenado, relido do disco, igual", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const contas = [ana!.address, bruno!.address]

    // Channel state: room, category, role, assignment, presentation, nickname.
    await ana!.session.upsertCategory(canal, { category: "arquivo", position: 1 })
    await ana!.session.upsertRoom(canal, { room: "avisos", name: "avisos", category: "arquivo", kind: "text" })
    await ana!.session.defineRole(canal, { role: "guarda", name: "Guarda", powers: ["fixar"] })
    await ana!.session.assignRoles(canal, bruno!.address, ["guarda"])
    await ana!.session.updateSpaceMeta(canal, { name: "Casa da Ana", topic: "registo" })
    await ana!.session.setNickname(canal, bruno!.address, "Bê")
    await ana!.session.updateProfile({ displayName: "Ana Maria", donations: [] })

    // Conversation: message, edit, reaction, redaction, a pin.
    const ID = "registo-0000000001"
    const OUTRA = "registo-0000000002"
    await ana!.session.send(canal, mensagemAEnviar("primeira", undefined, undefined, { id: ID, sentAt: Date.now() }))
    await ana!.session.send(canal, mensagemAEnviar("segunda", undefined, undefined, { id: OUTRA, sentAt: Date.now() }))
    await ana!.session.editMessage(canal, ID, "primeira, emendada")
    await ana!.session.reactToMessage(canal, ID, "👍")
    await ana!.session.deleteMessage(canal, OUTRA)
    await ana!.session.pinMessage(canal, "avisos", { id: ID, sender: ana!.address, body: "primeira", sentAt: Date.now() })

    await ate(
      () => {
        const l = leitura(bruno!.session, canal, contas)
        return (
          l.salas.some((s) => s.room === "avisos") &&
          l.categorias.some((c) => c.category === "arquivo") &&
          l.atribuidos[bruno!.address]!.includes("guarda") &&
          l.letreiro?.name === "Casa da Ana" &&
          l.apelidos[bruno!.address] === "Bê" &&
          l.nomes[ana!.address] === "Ana Maria" &&
          l.reaccoes.length === 1 &&
          l.fixadas.length === 1 &&
          entradasDoCanal(bruno!.vault.contents, canal).some((e) => e.payload.t === "redact")
        )
      },
      "o Bruno tem o estado e a conversa",
      30_000,
    )
    await bruno!.session.flush()
    const antes = leitura(bruno!.session, canal, contas)
    expect(antes.historia.length).toBeGreaterThan(0)
    expect(antes.fundador).toBe(ana!.address)

    const relido = await recarregar(bruno!)
    expect(leitura(relido.session, canal, contas)).toEqual(antes)
  }, 120_000)

  it("um estado repetido conta como repetido e não muda a leitura", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"])
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const contas = [ana!.address, bruno!.address]
    await ana!.session.upsertRoom(canal, { room: "avisos", name: "avisos", kind: "text" })
    await ana!.session.defineRole(canal, { role: "guarda", name: "Guarda", powers: ["fixar"] })
    await ate(
      () => bruno!.session.roomsOf(canal).some((s) => s.room === "avisos") && bruno!.session.rolesOf(canal).some((c) => c.role === "guarda"),
      "o Bruno tem a sala e o cargo",
      30_000,
    )
    await bruno!.session.flush()
    const antes = leitura(bruno!.session, canal, contas)
    const repetidosAntes = bruno!.session.estatisticasDoEstado.repetidos

    await ana!.session.republishRooms(canal)
    await ana!.session.republishAuthority(canal)
    await ate(() => bruno!.session.estatisticasDoEstado.repetidos > repetidosAntes, "o Bruno conta a repetição", 30_000)
    await bruno!.session.flush()
    expect(leitura(bruno!.session, canal, contas)).toEqual(antes)
  }, 120_000)
})
