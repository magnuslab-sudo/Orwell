import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"

/**
 * The official community's icon after its banner is saved again WITHOUT a new image
 * (1.4.18). The properties sheet then hands the core the icon by reference (`iconRef`),
 * and the core holds the stored icon as `{ ref }`. Every other channel inflates it on the
 * way out. The public room must too: without the bytes, the server's state has no icon,
 * and Explore's official card draws none.
 */

const ICONE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor({ explorar: true, salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

describe("the official community's icon in Explore, after the banner is saved again", { timeout: 120_000 }, () => {
  it("the name changes and the icon stays: the index still carries the icon", async () => {
    const [fundador] = await contasDeTeste(servidor, ["Funda"])
    abertas.push(fundador!)
    const sala = servidor.sala
    await ate(() => fundador!.session.salaPublica.juntos, "the founder joined the public room")
    await ate(() => fundador!.session.mayEditChannel(sala), "the founder may edit it")
    await fundador!.session.updateSpaceMeta(sala, { name: "Orwell", icon: ICONE })
    await ate(() => fundador!.session.spaceMeta(sala)?.iconRef !== undefined, "the founder's banner is stored by reference")
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    expect((await ana!.session.explore().index()).oficial?.icone).toBe(ICONE)

    // As the properties sheet saves a new topic: the icon goes by its reference.
    const iconRef = fundador!.session.spaceMeta(sala)!.iconRef!
    await fundador!.session.updateSpaceMeta(sala, { name: "Orwell", topic: "novo tema", iconRef })
    await ate(() => fundador!.session.spaceMeta(sala)?.topic === "novo tema", "the new banner came back from the room")
    expect((await ana!.session.explore().index()).oficial?.icone).toBe(ICONE)
  })
})
