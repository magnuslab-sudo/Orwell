import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"

/**
 * The official community in Explore (1.4.13), through a real session: the index
 * carries the server's public community as `oficial`, only when it is the community this
 * server announced in `hello.ok`, and a server without one gives none.
 */

let comSala: ServidorDeTeste
let semSala: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const aFechar: ServidorDeTeste[] = []
beforeAll(async () => {
  comSala = await levantarServidor({ explorar: true, salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
  semSala = await levantarServidor({ explorar: true })
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  for (const servidor of aFechar.splice(0)) await servidor.fechar()
  await comSala?.fechar()
  await semSala?.fechar()
})

describe("the official community in Explore, in the core (1.4.13)", { timeout: 120_000 }, () => {
  it("a newcomer who did not join it at sign-up reads it in the index, with its member count", async () => {
    const [ana] = await contasDeTeste(comSala, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const { listings, oficial } = await ana!.session.explore().index()
    expect(listings).toEqual([])
    expect(oficial).toEqual({ canal: comSala.sala, membros: expect.any(Number) })
  })

  it("1.4.14: the entry carries the official community's real icon, the one its founder published, for a newcomer who is not in it", async () => {
    // A 1x1 PNG: what the properties sheet publishes, inline, in `space.meta`.
    const ICONE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    /*
      Its own server. Since the 1.4.16.1 server hotfix the index page is kept for
      a minute, and only a change to the listings drops it: on the shared server
      the test above already read page 1, and this read got that kept page,
      from before the icon. A new icon shows in Explore within the minute.
    */
    const comSala = await levantarServidor({ explorar: true, salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
    aFechar.push(comSala)
    const [fundador] = await contasDeTeste(comSala, ["Funda"])
    abertas.push(fundador!)
    await ate(() => fundador!.session.salaPublica.juntos, "the founder joined the public room")
    await ate(() => fundador!.session.mayEditChannel(comSala.sala), "the founder may edit it")
    await fundador!.session.updateSpaceMeta(comSala.sala, { name: "Orwell", icon: ICONE })
    const [ana] = await contasDeTeste(comSala, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    // The server took it: the founder's own copy came back from the room (the vault keeps it by reference). One read then: the index has a rate limit.
    await ate(() => fundador!.session.spaceMeta(comSala.sala)?.iconRef !== undefined, "the founder's banner is stored")
    const { oficial } = await ana!.session.explore().index()
    expect(oficial).toEqual({ canal: comSala.sala, membros: expect.any(Number), icone: ICONE })
  })

  it("a server without the public community: no official entry", async () => {
    const [ana] = await contasDeTeste(semSala, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    expect((await ana!.session.explore().index()).oficial).toBeUndefined()
  })
})
