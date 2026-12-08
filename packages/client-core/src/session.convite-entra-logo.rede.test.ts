import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { friendsOfTies } from "@enclave/protocol"
import { ate, canalComTodos, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * An invite by address seats the person at once (12/2026).
 *
 * "Once I am invited, I join the community automatically." Before, inviting only
 * sent a private message; the invitee had to accept, and then waited until a
 * device of the inviter came online to commit the seat. Now the inviter's
 * device, which is online by definition when it invites, seats the person in
 * the same gesture. The invitee does not have to be online: the Welcome waits
 * on the server. The private message still goes, so the person knows who
 * invited them and to what.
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

async function amigos(a: ContaDeTeste, b: ContaDeTeste): Promise<string> {
  const dm = await a.session.openDirect(b.address)
  await ate(() => b.session.channels.includes(dm), `${b.nome} entra na directa`)
  await a.session.sendFriendRequest(dm)
  await ate(() => b.session.friendTies().get(a.address)?.link === "pedido-recebido", `o pedido chega a ${b.nome}`)
  await b.session.acceptFriend(dm, a.address)
  await ate(() => friendsOfTies(a.session.friendTies()).includes(b.address), "os dois são amigos")
  return dm
}

describe("convidar mete a pessoa logo", () => {
  it("a convidada entra sem aceitar, e o convite chega na conversa", async () => {
    contas = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await amigos(ana, bruno)
    const canal = await canalComTodos(servidor, ana, [])

    await ana.session.invite(canal, bruno.address)

    // In the channel with no answer from Bruno.
    await ate(() => bruno.session.channels.includes(canal), "Bruno entra sem aceitar", 30_000)
    expect(ana.session.membersOf(canal).map(String)).toContain(bruno.address)
    // And the private message still says who invited him, and to what.
    await ate(() => bruno.session.channelInvites().size === 1, "o convite chega ao Bruno", 30_000)
    // A second invite is refused: he is already there.
    await expect(ana.session.invite(canal, bruno.address)).rejects.toThrow("that person is already in this channel")
  }, 120_000)

  it("a convidada desligada entra quando liga, com quem convidou já desligado", async () => {
    contas = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await amigos(ana, bruno)
    const canal = await canalComTodos(servidor, ana, [])

    bruno.session.disconnect()
    await ana.session.invite(canal, bruno.address)
    await ate(() => ana.session.membersOf(canal).map(String).includes(bruno.address), "Ana sentou o Bruno", 30_000)
    await ana.session.flush()
    ana.session.disconnect()

    // Nobody of the channel is online now. Bruno connects and is in.
    await bruno.session.connect()
    await ate(() => bruno.session.channels.includes(canal), "Bruno entra sozinho", 60_000)
  }, 180_000)
})
