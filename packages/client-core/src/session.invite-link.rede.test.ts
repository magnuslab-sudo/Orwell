import { toBase64, type Payload } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  divergencias,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The invite link that works with nobody online (1.4.9, slice L4; L-T18, L-T19, L-T20, L-T23).
 * Real sessions against a real server. The founder makes a link and goes offline; a stranger
 * joins with the link alone; members applying the commit later agree on the tree.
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

const ORIGEM = "https://orwell.example"

function texto(body: string): Payload {
  return { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body, attachments: [], mentions: [], links: [] }
}

function leu(conta: ContaDeTeste, canal: string, body: string): boolean {
  return (conta.vault.contents.history[canal] ?? []).some((m) => (m.payload as { body?: unknown }).body === body)
}

describe("invite link with nobody online (L4)", { timeout: 240_000 }, () => {
  it("L-T18: the founder makes a link and leaves; a stranger joins alone; the founder reads them on return", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const url = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    expect(url.startsWith(`${ORIGEM}/l/`)).toBe(true)

    ana!.session.disconnect()
    bruno!.session.disconnect()

    const entrou = await carla!.session.inviteLinks().join(url)
    expect(entrou).toBe(canal)
    await ate(() => carla!.session.channels.includes(canal), "Carla is in the community", 30_000)
    expect(carla!.session.membersOf(canal).map(String).sort()).toEqual([ana!.address, bruno!.address, carla!.address].sort())

    await ana!.session.connect()
    await ate(() => ana!.session.membersOf(canal).map(String).includes(carla!.address), "Ana sees Carla after reconnecting", 30_000)
    await carla!.session.send(canal, texto("olá a todos"))
    await ate(() => leu(ana!, canal, "olá a todos"), "Ana reads Carla", 30_000)
    await ana!.session.send(canal, texto("bem-vinda"))
    await ate(() => leu(carla!, canal, "bem-vinda"), "Carla reads Ana", 30_000)
    // Bruno is offline: his profile reaches Carla when he is back, so it is left out here.
    await ate(() => divergencias([ana!, carla!], canal).filter((tipo) => tipo !== "perfil").length === 0, "Ana and Carla agree", 30_000)
  })

  it("L-T19: after an epoch change an online member refreshes the card, and the same link still works", async () => {
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const url = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    // An ordinary seat moves the epoch: the first card is now stale.
    await ana!.session.seat(canal, carla!.address)
    await ate(() => carla!.session.channels.includes(canal), "Carla seated", 30_000)
    const entrou = await dora!.session.inviteLinks().join(url)
    expect(entrou).toBe(canal)
    await ate(() => ana!.session.membersOf(canal).map(String).includes(dora!.address), "Ana sees Dora", 30_000)
  })

  it("L-T20: a revoked link opens nothing, and says so", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const links = ana!.session.inviteLinks()
    const url = await links.create(canal, { origin: ORIGEM })
    const [link] = links.linksOf(canal)
    await links.revoke(canal, link!.linkId)
    await expect(carla!.session.inviteLinks().join(url)).rejects.toThrow("the invite link is no longer valid")
    expect(carla!.session.channels.includes(canal)).toBe(false)
    expect(ana!.session.membersOf(canal).map(String)).not.toContain(carla!.address)
  })

  it("L-T20b: a link made by a device that then left the account is revoked with it, and opens nothing (G-3)", async () => {
    const [ana, bruno, carla] = (await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    abertas.push(ana, bruno, carla)
    const canal = await canalComTodos(servidor, ana, [bruno])
    const phone = await emparelharAparelho(ana)
    await ate(() => phone.session.channels.includes(canal), "the phone is in the community", 30_000)
    // The seat comes first, and the account's rights in the channel right after it.
    await ate(() => phone.session.may(canal, "convidar"), "the phone may invite", 30_000)
    const url = await phone.session.inviteLinks().create(canal, { origin: ORIGEM })
    const of = (who: ContaDeTeste) => who.session.inviteLinks().linksOf(canal)
    await ate(() => of(ana).length === 1 && of(bruno).length === 1, "everybody knows the link", 30_000)

    await ana.session.revokeDevice(toBase64(phone.session.identity.deviceSigningPublicKey))
    phone.session.disconnect()
    await expect(carla.session.inviteLinks().join(url)).rejects.toThrow("the invite link is no longer valid")
    await ate(() => of(ana)[0]!.revogada && of(bruno)[0]!.revogada, "shown as revoked", 30_000)
    expect(carla.session.channels.includes(canal)).toBe(false)
    expect(ana.session.inviteLinks().intrudersOf(canal)).toEqual([])
  })

  it("L-T20c: the server alone refuses the link of a removed device, when no client revoked it (G-3)", async () => {
    const [ana, carla] = (await contasDeTeste(servidor, ["Ana", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    abertas.push(ana, carla)
    const canal = await canalComTodos(servidor, ana, [])
    const phone = await emparelharAparelho(ana)
    await ate(() => phone.session.channels.includes(canal), "the phone is in the community", 30_000)
    // The seat comes first, and the account's rights in the channel right after it.
    await ate(() => phone.session.may(canal, "convidar"), "the phone may invite", 30_000)
    const url = await phone.session.inviteLinks().create(canal, { origin: ORIGEM })
    // A client up to 1.4.19 revokes the device and says nothing about its links.
    ana.session.inviteLinks().revokeLinksOfRemovedDevices = async () => {}
    await ana.session.revokeDevice(toBase64(phone.session.identity.deviceSigningPublicKey))
    phone.session.disconnect()
    await expect(carla.session.inviteLinks().join(url)).rejects.toThrow("the invite link is no longer valid")
    expect(carla.session.channels.includes(canal)).toBe(false)
  })

  it("L-T26: the chosen lifetime is signed into the link, and the list gives the same URL back to copy (1.4.15)", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const links = ana!.session.inviteLinks()
    const url = await links.create(canal, { origin: ORIGEM, validadeMs: 86_400_000 })
    const [link] = links.linksOf(canal, ORIGEM)
    expect(link!.url).toBe(url)
    expect(link!.expira - link!.em).toBe(86_400_000)
    // Without the origin, no URL: the old shape, for callers that only list.
    expect(links.linksOf(canal)[0]).not.toHaveProperty("url")
  })

  it("L-T21: a link made by an admin who then lost the role: the joiner is removed by the founder's device and noted as an intruder", async () => {
    const [ana, bruno, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, dora!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => bruno!.session.inviteLinks().gateOpen(canal) && (bruno!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Bruno is admin", 30_000)
    const url = await bruno!.session.inviteLinks().create(canal, { origin: ORIGEM })
    // The role goes with an application message: the epoch, and the card, stay.
    await ana!.session.assignRoles(canal, bruno!.address, [])
    await ate(() => !(ana!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Ana's book says Bruno is no admin", 30_000)

    await dora!.session.inviteLinks().join(url)
    // The mark is transient (forgotten once the person is out of the tree): the log code is what stays.
    await ate(() => ana!.avisos.includes("invite-link-intruder"), "Ana judges Dora an intruder", 30_000)
    await ate(() => !ana!.session.membersOf(canal).map(String).includes(dora!.address), "Ana's device removes Dora", 30_000)
    await ate(() => !bruno!.session.membersOf(canal).map(String).includes(dora!.address), "Bruno applies the removal", 30_000)
  })

  it("L-T21b: an intruder is hidden at once by a member who may not expel; an admin offline at the time removes them on return", async () => {
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [bruno!, carla!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => (bruno!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Bruno is admin", 30_000)
    const url = await bruno!.session.inviteLinks().create(canal, { origin: ORIGEM })
    await ana!.session.assignRoles(canal, bruno!.address, [])
    await ate(() => !(carla!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Carla's book says Bruno is no admin", 30_000)
    ana!.session.disconnect()

    await dora!.session.inviteLinks().join(url)
    await ate(() => carla!.session.inviteLinks().intrudersOf(canal).includes(dora!.address), "Carla judges Dora an intruder", 30_000)
    // Still in the tree (nobody online may expel), and already not in Carla's member list.
    expect(carla!.session.membersOf(canal).map(String)).not.toContain(dora!.address)

    await ana!.session.connect()
    await ate(() => !bruno!.session.membersOf(canal).map(String).includes(dora!.address), "Ana removes Dora on return", 60_000)
    await ate(() => carla!.session.inviteLinks().intrudersOf(canal).length === 0, "Carla forgets the mark once Dora is out", 30_000)
  })

  it("L-T22: the server serves another link's card: the join fails with the sentence of Erro 381, the group is unchanged", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const links = ana!.session.inviteLinks()
    const urlA = await links.create(canal, { origin: ORIGEM })
    await links.create(canal, { origin: ORIGEM })
    const [a, b] = links.linksOf(canal)
    const db = new DatabaseSync(servidor.baseDeDados)
    try {
      db.prepare(
        "UPDATE ligacoes_de_convite SET card = (SELECT card FROM ligacoes_de_convite WHERE channel = ? AND link_id = ?) WHERE channel = ? AND link_id = ?",
      ).run(canal, b!.linkId, canal, a!.linkId)
    } finally {
      db.close()
    }
    const antes = ana!.session.membersOf(canal).map(String).sort()
    await expect(carla!.session.inviteLinks().join(urlA)).rejects.toThrow("the invite link card did not open")
    expect(carla!.session.channels.includes(canal)).toBe(false)
    expect(ana!.session.membersOf(canal).map(String).sort()).toEqual(antes)
  })

  it("L-T23: two strangers by the same link, one after the other: one leaf each, everybody agrees", async () => {
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [bruno!])
    const url = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    await carla!.session.inviteLinks().join(url)
    await dora!.session.inviteLinks().join(url)
    const todos = [ana!, bruno!, carla!, dora!]
    for (const conta of todos) {
      await ate(() => conta.session.membersOf(canal).length === 4, `${conta.nome} sees 4 members`, 30_000)
    }
    expect(ana!.avisos).not.toContain("invite-link-intruder")
    // A card brings no portrait: names come by the profile request, which waits for members heard alive.
    for (const conta of todos) await conta.session.send(canal, texto(`olá de ${conta.nome}`))
    await ate(() => divergencias(todos, canal).length === 0, "everybody agrees", 150_000).catch((e) => {
      throw new Error(`${(e as Error).message}: ${divergencias(todos, canal).join(",")} ${todos.map((c) => `${c.nome}:${todos.filter((o) => !c.vault.contents.directory[o.address]?.payload["displayName"]).map((o) => o.nome).join("+")}`).join(" ")}`)
    })
  })

  it("L-T23b: the founder is offline; one stranger joins and stays a while, then a second stranger joins by the same link (an Explore listing)", async () => {
    const [ana, carla, dora] = await contasDeTeste(servidor, ["Ana", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [])
    const url = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    ana!.session.disconnect()

    await carla!.session.inviteLinks().join(url)
    await ate(() => carla!.session.channels.includes(canal), "Carla is in the community", 30_000)
    // The first stranger is the only device awake: hers is the device that keeps the link's card current.
    await new Promise((r) => setTimeout(r, 15_000))
    carla!.session.disconnect()

    const entrou = await dora!.session.inviteLinks().join(url)
    expect(entrou).toBe(canal)
    await ate(() => dora!.session.channels.includes(canal), "Dora is in the community", 30_000)
    await ana!.session.connect()
    await ate(() => ana!.session.membersOf(canal).length === 3, "Ana sees three members on return", 30_000)
  })

  it("L-T23c: the founder is offline; one stranger joins and leaves at once, then a second stranger joins by the same link", async () => {
    const [ana, carla, dora] = await contasDeTeste(servidor, ["Ana", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [])
    const url = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    ana!.session.disconnect()

    await carla!.session.inviteLinks().join(url)
    // A phone closed right after the join: the card of the new epoch must already be on the server.
    carla!.session.disconnect()

    const entrou = await dora!.session.inviteLinks().join(url)
    expect(entrou).toBe(canal)
    await ate(() => dora!.session.channels.includes(canal), "Dora is in the community", 30_000)
  })

  it("L-T23d: a private link and the Explore listing's, the founder offline; a join by the private link leaves the listing's working, and carries no private link", async () => {
    const [ana, carla, dora] = await contasDeTeste(servidor, ["Ana", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [])
    const privada = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    const outraPrivada = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM })
    const daListagem = await ana!.session.inviteLinks().create(canal, { origin: ORIGEM, publica: true })
    ana!.session.disconnect()

    // Carla never received the listing's link in the group (she was not a member then).
    await carla!.session.inviteLinks().join(privada)
    const daCarla = carla!.session.inviteLinks().linksOf(canal).map((l) => l.linkId)
    const id = (url: string) => carla!.session.inviteLinks().storedFromUrl(url)?.convite.linkId
    expect(daCarla).toContain(id(daListagem))
    // The card carries the public link only: the other private link stays with who made it.
    expect(id(outraPrivada)).toBeUndefined()
    carla!.session.disconnect()

    expect(await dora!.session.inviteLinks().join(daListagem)).toBe(canal)
    await ate(() => dora!.session.channels.includes(canal), "Dora is in the community", 30_000)
  })
})

