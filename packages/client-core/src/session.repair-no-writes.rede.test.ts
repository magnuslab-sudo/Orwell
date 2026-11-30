import { Session } from "@enclave/client-core"
import { friendsOfTies } from "@enclave/protocol"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The friend repair on each connection does not write the whole vault (1.3.31).
 *
 * Measured on a phone profile (WebKit, 110 communities, 50 friends): opening the
 * app wrote the whole vault 188 times in 16 s, 1 GB of JSON, and the browser
 * killed the page ("A problem repeatedly occurred"). `syncFriendships` calls
 * `repairInvite` for every friend, and each call wrote the vault to record the
 * attempt and again to restore it when the friend was reading. Friends with a dead
 * seat each got a commit, and each own commit writes the vault twice.
 *
 * What is pinned: with every friend reading, a pass writes no vault of its own;
 * with dead seats, a connection repairs at most `REPARACOES_POR_LIGACAO` of them.
 */

const AMIGOS = 5
const aberturaAntes = Session.ABERTURA_ASSENTE_MS
let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterAll(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

async function fazerAmigos(dono: ContaDeTeste, amiga: ContaDeTeste): Promise<void> {
  const directa = await amiga.session.openDirect(dono.address)
  await ate(() => dono.session.channels.includes(directa), `${amiga.nome}'s direct reaches the owner`)
  await amiga.session.sendFriendRequest(directa)
  await ate(() => dono.session.friendTies().get(amiga.address)?.link === "pedido-recebido", `${amiga.nome}'s request arrives`)
  await dono.session.acceptFriend(directa, amiga.address)
  await ate(() => friendsOfTies(dono.session.friendTies()).includes(amiga.address), `friends with ${amiga.nome}`)
}

/** Waits until no vault write happened for `quietoMs`, and returns how many happened since `desde`. */
async function escritasAteAssentar(conta: ContaDeTeste, desde: number, quietoMs = 1_500): Promise<number> {
  let ultima = conta.backend.escritas
  let paradoDesde = Date.now()
  await ate(() => {
    if (conta.backend.escritas !== ultima) {
      ultima = conta.backend.escritas
      paradoDesde = Date.now()
    }
    return Date.now() - paradoDesde >= quietoMs
  }, "the vault settles", 60_000)
  return conta.backend.escritas - desde
}

describe("friend repair without whole-vault writes", { timeout: 240_000 }, () => {
  let dono: ContaDeTeste
  let feed: string
  let amigas: ContaDeTeste[]

  it("with every friend reading, a repair pass writes the vault at most twice, whatever the number of friends", async () => {
    const contas = await contasDeTeste(servidor, ["Owner", ...Array.from({ length: AMIGOS }, (_, i) => `Friend${i}`)])
    abertas.push(...contas)
    dono = contas[0]!
    amigas = contas.slice(1)
    for (const amiga of amigas) await fazerAmigos(dono, amiga)
    feed = dono.session.feedChannel
    await ate(
      () => amigas.every((amiga) => (dono.vault.contents.transmitters?.[feed] ?? []).includes(amiga.address)),
      "every friend is heard in the owner's feed",
      60_000,
    )
    await dono.session.flush()
    await escritasAteAssentar(dono, dono.backend.escritas)
    const seat = vi.spyOn(dono.session, "seat")
    const antes = dono.backend.escritas

    await dono.session.syncFriendships()
    const escritas = await escritasAteAssentar(dono, antes)
    console.info(`[repair] ${AMIGOS} live friends: ${escritas} vault writes`)

    expect(seat).not.toHaveBeenCalled()
    // Before: two per friend (14 for five). Now none of its own; one or two writes of
    // other records that arrive meanwhile (profiles, transmitters) can land in the window.
    expect(escritas).toBeLessThanOrEqual(2)
    seat.mockRestore()
  })

  it("a costly repair waits until the opening settles, and runs once it has", async () => {
    await dono.vault.update((contents) => {
      contents.transmitters = { ...contents.transmitters, [feed]: [amigas[0]!.address] }
      contents.repairAttempts = {}
    })
    const seat = vi.spyOn(dono.session, "seat")
    Session.ABERTURA_ASSENTE_MS = 3_600_000
    try {
      await dono.session.syncFriendships()
      expect(seat).not.toHaveBeenCalled()
    } finally {
      Session.ABERTURA_ASSENTE_MS = aberturaAntes
      seat.mockRestore()
    }
  })

  it("with dead seats, one connection repairs at most REPARACOES_POR_LIGACAO of them", async () => {
    Session.ABERTURA_ASSENTE_MS = 0
    // Every friend but one looks never heard from: the seat is dead, and the repair is real.
    await dono.vault.update((contents) => {
      contents.transmitters = { ...contents.transmitters, [feed]: [amigas[0]!.address] }
      contents.repairAttempts = {}
    })
    const seat = vi.spyOn(dono.session, "seat")

    await dono.session.syncFriendships()
    const primeira = seat.mock.calls.length
    await dono.session.syncFriendships()

    expect(primeira).toBeGreaterThan(0)
    expect(primeira).toBeLessThanOrEqual(Session.REPARACOES_POR_LIGACAO)
    // The rest waits for the next connection, not for the next pass of this one.
    expect(seat.mock.calls.length).toBe(primeira)
    seat.mockRestore()
    Session.ABERTURA_ASSENTE_MS = aberturaAntes
  })
})
