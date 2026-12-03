import { moradaDaVozPublica, type Payload } from "@enclave/protocol"
import { afterEach, describe, expect, it } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { temGrupo } from "./grupos/armazemDeGrupos.js"

/**
 * "Joining the channel" for channels the account never joined (reported on 1.4.3).
 *
 * A call in a voice room of the public room is a small MLS group of the device
 * in the call (`vozPublica.ts`). The device that makes it ran the "missing
 * devices" pass on it, like on any channel it creates, and seated its sibling
 * devices there. The sibling showed the group as a channel with no name, dropped
 * it at its next join of the public room, and the next Welcome re-delivery
 * ("Sync the account") died on a spent key package and became a seat request:
 * "joining the channel", with nobody to answer it, for days. One line per voice room.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

const juntar = (room: string): Payload => ({ t: "voice.join", room, at: Date.now() }) as unknown as Payload
const sair = (room: string): Payload => ({ t: "voice.leave", room, at: Date.now() }) as unknown as Payload
const pausa = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The account with a paired phone, in a public room with one voice room. */
async function contaComTelemovel(): Promise<{ s: ServidorDeTeste; ana: ContaDeTeste; telemovel: ContaDeTeste; room: string; grupo: string }> {
  servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 1000 } })
  const s = servidor
  contas = await contasDeTeste(s, ["ana"])
  const [ana] = contas as [ContaDeTeste]
  await ate(() => ana.session.salaPublica.juntos, "Ana in the public room")
  const telemovel = await emparelharAparelho(ana)
  contas.push(telemovel)
  await ate(() => telemovel.session.salaPublica.juntos, "the phone in the public room", 30_000)
  const room = `voz-${Date.now().toString(36)}`
  await ana.session.upsertRoom(s.sala, { room, name: "Voz", kind: "voice", position: 100 })
  await ate(() => telemovel.session.roomsOf(s.sala).some((sala) => sala.room === room), "the phone sees the voice room")
  return { s, ana, telemovel, room, grupo: moradaDaVozPublica(s.sala, room) }
}

describe("the voice group of a call is one device's, never a sibling's channel", () => {
  it("a call on the computer does not seat the phone in its voice group", async () => {
    const { s, ana, telemovel, room, grupo } = await contaComTelemovel()
    await ana.session.send(s.sala, juntar(room))
    expect(temGrupo(ana.vault.contents, grupo)).toBe(true)
    // The missing-devices pass runs right after the group is made, without waiting.
    await pausa(4000)
    expect(temGrupo(telemovel.vault.contents, grupo)).toBe(false)
    expect(telemovel.session.channels).not.toContain(grupo)
    expect(telemovel.session.seatsPending()).not.toContain(grupo)
    await ana.session.send(s.sala, sair(room))
  }, 120_000)

  it("a phone not in the call refuses a voice group Welcome (an older computer sends it), and Sync the account brings no joining line", async () => {
    const { s, ana, telemovel, room, grupo } = await contaComTelemovel()
    await ana.session.send(s.sala, juntar(room))
    // What a 1.4.3 computer did on its own: seat the account's missing devices in the group.
    expect(await ana.session.seat(grupo, ana.address)).toBe("invited")
    await pausa(4000)
    expect(temGrupo(telemovel.vault.contents, grupo)).toBe(false)
    expect(telemovel.session.channels).not.toContain(grupo)
    await ana.session.send(s.sala, sair(room))

    await telemovel.session.resyncWelcomes()
    await pausa(4000)
    await telemovel.session.flush()
    expect(telemovel.vault.contents.lugaresPorPedir?.[grupo]).toBeUndefined()
    expect(telemovel.session.seatsPending()).not.toContain(grupo)
  }, 120_000)

  it("a joining line already stuck for a voice group leaves at the next connection", async () => {
    const { telemovel, grupo } = await contaComTelemovel()
    telemovel.session.disconnect()
    // What a phone on 1.4.3 holds: the dead Welcome of a voice group, as a seat request.
    await telemovel.vault.update((contents) => {
      contents.lugaresPorPedir = { ...contents.lugaresPorPedir, [grupo]: { desde: Date.now() - 60_000, tentativas: 2, proxima: 0 } }
    })
    await telemovel.session.flush()
    const outra = await recarregar(telemovel, "frase-do-telemovel")
    outra.session.loadIdentity()
    await outra.session.connect()
    contas.push(outra as ContaDeTeste)
    await ate(() => outra.session.salaPublica.juntos, "the phone back in the public room", 30_000)
    await ate(() => !outra.session.seatsPending().includes(grupo), "the voice group leaves the joining list", 15_000)
    await outra.session.flush()
    expect(outra.vault.contents.lugaresPorPedir?.[grupo]).toBeUndefined()
  }, 120_000)

  it("a real channel of the account still shows as joining on the phone, then opens", async () => {
    servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 1000 } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    const canal = await canalComTodos(s, bruno, [ana])
    await bruno.session.send(canal, { t: "message", body: "hello", sentAt: Date.now(), id: "m-voz-irmao-1" } as unknown as Payload)
    await ate(() => ana.session.history(canal).some((e) => e.payload["body"] === "hello"), "Ana reads Bruno")
    const telemovel = await emparelharAparelho(ana)
    contas.push(telemovel)
    await ate(() => telemovel.session.channels.includes(canal), "the phone is seated in the channel", 60_000)
    await ate(() => telemovel.session.history(canal).length > 0, "the phone has the history", 60_000)

    // The phone loses its group state there, offline: back on, it waits for its seat.
    telemovel.session.disconnect()
    await telemovel.vault.update((contents) => {
      delete contents.groups[canal]
      if (contents.gruposNoArmazem) delete contents.gruposNoArmazem.canais[canal]
    })
    await telemovel.session.flush()
    const outra = await recarregar(telemovel, "frase-do-telemovel")
    outra.session.loadIdentity()
    expect(outra.session.seatsPending()).toContain(canal)
    await outra.session.connect()
    contas.push(outra as ContaDeTeste)
    await ate(() => outra.session.channels.includes(canal), "the channel opens on the phone", 60_000)
    expect(outra.session.seatsPending()).not.toContain(canal)
  }, 180_000)
})
