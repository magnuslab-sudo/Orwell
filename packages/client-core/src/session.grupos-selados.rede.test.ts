import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
import { Session } from "./session.js"
import { Vault } from "./vault.js"

/**
 * Phones keep the groups of private rooms sealed until they use one (1.4.0,
 * decision D2: "phones load only the groups of rooms they open").
 *
 * A phone opens cold with a private room in its vault: the room's group stays
 * as stored bytes, the community's group is decoded, and the room is still in
 * the channel list. A message into the room decodes it, and the phone reads
 * it. A desktop on the same vault decodes everything, as before.
 */

let servidor: ServidorDeTeste
const abertas: { session: Session }[] = []
/** The vault of the last reopened device: its anchors say whether an event of the room arrived. */
let cofreReaberto: Vault
let contas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  for (const aberta of abertas.splice(0)) aberta.session.disconnect()
  desligarContas(contas)
  contas = []
})

afterAll(async () => {
  await servidor?.fechar()
})

const corpos = (session: Session, canal: string): string[] =>
  session
    .history(canal)
    .map((entrada) => (entrada.payload as { body?: unknown }).body)
    .filter((corpo): corpo is string => typeof corpo === "string")

const dizer = (session: Session, canal: string, id: string, corpo: string, room?: string): Promise<void> =>
  session.send(canal, mensagemAEnviar(corpo, room, undefined, { id, sentAt: Date.now() }))

/** The page dies and opens again on the same disk, as this kind of device. */
async function reabrir(conta: ContaDeTeste, tipo: "iphone" | "mac", aoRestaurar?: (session: Session) => void): Promise<Session> {
  await conta.session.flush()
  conta.session.disconnect()
  const vault = new Vault(conta.backend)
  await vault.unlock("frase-passe-de-teste")
  cofreReaberto = vault
  const session = new Session(vault, { armazem: conta.armazem, descricaoDoAparelho: { tipo, cliente: "teste" } })
  abertas.push({ session })
  session.loadIdentity()
  // The groups as the unlock leaves them, before the connection: the sealing itself.
  await session.restore()
  aoRestaurar?.(session)
  await session.connect()
  return session
}

describe("sealed groups on phones (1.4.0)", () => {
  it("a phone opens with the private room sealed, keeps it in the list, and decodes it at the first message", async () => {
    contas = await contasDeTeste(servidor, ["ana", "bruno"], { salaComum: false })
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    const pai = await canalComTodos(servidor, ana, [bruno])
    await ana.session.defineRole(pai, { role: "equipa", name: "Equipa", powers: [] })
    await ana.session.assignRoles(pai, bruno.address, ["equipa"])
    await ate(() => bruno.session.rolesFor(pai, bruno.address).includes("equipa"), "Bruno knows his role", 30_000)
    const { canal: filho } = await ana.session.salasPrivadas.criarSalaD2(pai, { room: "equipa", name: "equipa-selada", kind: "text", position: 100 }, { escolha: "privada", cargos: ["equipa"] })
    await dizer(ana.session, filho, "selado-00001", "antes-de-fechar", "equipa")
    await ate(() => corpos(bruno.session, filho).includes("antes-de-fechar"), "Bruno reads the private room", 60_000)

    // Nothing more on its way into the room: Ana goes away, and Bruno's anchor in it stops moving.
    // (A seat is followed by the room's history sent again; under load it can land after the line.)
    ana.session.disconnect()
    let ancora = -2
    await ate(() => {
      const agora = bruno.vault.contents.lastSeq[filho] ?? -1
      const parado = agora === ancora
      ancora = agora
      return parado
    }, "Bruno's anchor in the room is still", 30_000, 3_000)

    // Cold start as a phone: the private room's group is sealed; the community's is decoded.
    let seladosAoAbrir = -1
    const ancoraAoAbrir = bruno.vault.contents.lastSeq[filho] ?? -1
    const telemovel = await reabrir(bruno, "iphone", (s) => (seladosAoAbrir = s.gruposEmMemoria.selados))
    expect(seladosAoAbrir).toBe(1)
    /*
      After the connection the room stays sealed unless something arrived in it: the
      connection's own sweeps never open it. Under load a late event of the room (a
      resend after the seat) can land now; then the room's anchor moved past the one
      it had, and that is a message opening the group, as it should.
    */
    if (telemovel.gruposEmMemoria.selados === 0) {
      expect(cofreReaberto.contents.lastSeq[filho] ?? -1).toBeGreaterThan(ancoraAoAbrir)
    }
    expect(telemovel.channels).toContain(filho)
    expect(telemovel.channels).toContain(pai)
    expect(corpos(telemovel, filho)).toContain("antes-de-fechar")
    await ana.session.connect()
    await dizer(ana.session, pai, "selado-00002", "no-pai", undefined)
    await ate(() => corpos(telemovel, pai).includes("no-pai"), "the phone reads the community")
    // Reading the community opens nothing in the room; Ana coming back may send into it, and then it opens.
    if (telemovel.gruposEmMemoria.selados === 0) {
      expect(cofreReaberto.contents.lastSeq[filho] ?? -1).toBeGreaterThan(ancoraAoAbrir)
    }

    // A message into the room: the phone decodes the group and reads it.
    await dizer(ana.session, filho, "selado-00003", "depois-de-abrir", "equipa")
    await ate(() => corpos(telemovel, filho).includes("depois-de-abrir"), "the phone reads the private room", 30_000)
    expect(telemovel.gruposEmMemoria.selados).toBe(0)

    // A desktop on the same disk decodes everything, as before.
    const brunoAgora = { ...bruno, session: telemovel }
    const computador = await reabrir(brunoAgora, "mac")
    expect(computador.gruposEmMemoria.selados).toBe(0)
    expect(computador.channels).toContain(filho)
  }, 180_000)
})
