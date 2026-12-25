import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A member with `fixar` alone still pins and unpins in the public room (1.4.17.1).
 *
 * The server now compares the whole room of a pin update with the room it holds
 * (`formaDaSala` in the protocol), and refuses any difference. This is the other
 * side of that rule: what the app sends when someone pins (`#publicarSala`) is
 * the room as it is, in a text room, in a voice room with the AFK mark, in a
 * room with a layout, and again after the founder changes the room.
 */

vi.setConfig({ testTimeout: 180_000 })

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

let ids = 0
const alvo = (sender: string) => ({ id: `pin-${++ids}-${Date.now()}`, sender, body: "x", sentAt: Date.now() })

describe("public room: a member whose role holds only fixar", () => {
  it("pins and unpins in every kind of room, and the rooms stay as the founder made them", async () => {
    servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana"])
    const ana = contas[0] as ContaDeTeste
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    const bruno = (await contasDeTeste(s, ["bruno"]))[0] as ContaDeTeste
    contas.push(bruno)
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined", 30_000)

    await ana.session.upsertRoom(s.sala, { room: "avisos", name: "Avisos", kind: "text", position: 2 })
    await ana.session.upsertRoom(s.sala, { room: "voz", name: "Voz", kind: "voice", position: 3, afk: { minutos: 15 } })
    await ana.session.upsertRoom(s.sala, { room: "ajuda", name: "Ajuda", kind: "text", layout: "tickets", position: 4 })
    await ana.session.defineRole(s.sala, { role: "fixa", name: "Fixa", powers: ["fixar"] })
    await ana.session.assignRoles(s.sala, bruno.address, ["fixa"])
    const salas = ["avisos", "voz", "ajuda"]
    await ate(() => bruno.session.mayPin(s.sala) && salas.every((room) => bruno.session.roomsOf(s.sala).some((sala) => sala.room === room)), "Bruno has the role and the rooms", 30_000)
    expect(bruno.session.may(s.sala, "gerirsalas", "avisos")).toBe(false)
    const comoAnaVe = (): string =>
      JSON.stringify(
        ana.session
          .roomsOf(s.sala)
          .filter((sala) => salas.includes(sala.room))
          .map((sala) => [sala.room, sala.name, sala.kind, sala.position])
          .sort(),
      )
    const antes = comoAnaVe()

    for (const room of salas) {
      const fixada = alvo(ana.address)
      await bruno.session.pinMessage(s.sala, room, fixada)
      await ate(() => ana.session.pinnedOf(s.sala, room).some((entrada) => entrada.id === fixada.id), `Ana sees the pin in ${room}`, 30_000)
      await bruno.session.unpinMessage(s.sala, room, fixada.id)
      await ate(() => ana.session.pinnedOf(s.sala, room).length === 0, `Ana sees the unpin in ${room}`, 30_000)
    }
    expect(comoAnaVe()).toBe(antes)
    expect(ana.session.salaAfk(s.sala)).toEqual({ room: "voz", minutos: 15 })

    // The founder renames and moves the room: the next pin repeats the new room, and passes.
    await ana.session.upsertRoom(s.sala, { room: "avisos", name: "Novidades", kind: "text", position: 7 })
    await ate(() => bruno.session.roomsOf(s.sala).some((sala) => sala.room === "avisos" && sala.name === "Novidades"), "Bruno sees the new name", 30_000)
    const outra = alvo(ana.address)
    await bruno.session.pinMessage(s.sala, "avisos", outra)
    await ate(() => ana.session.pinnedOf(s.sala, "avisos").some((entrada) => entrada.id === outra.id), "Ana sees the pin after the rename", 30_000)
    expect(ana.session.roomsOf(s.sala).find((sala) => sala.room === "avisos")).toMatchObject({ name: "Novidades", position: 7 })
  })
})
