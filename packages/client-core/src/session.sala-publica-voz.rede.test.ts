import { ambitoDaChamada, moradaDaVozPublica, type Payload } from "@enclave/protocol"
import { createSocket } from "node:dgram"
import { afterEach, describe, expect, it } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import type { SfuAviso } from "@enclave/client-core"
import { temGrupo } from "./grupos/armazemDeGrupos.js"

/**
 * Voice rooms of the public common room (1.4.0, plan 3.2), with a real server
 * and its media engine, as `session.uma-chamada.rede.test.ts` does. There is no
 * WebRTC here: what is measured is the session and the gateway. The call engine
 * speaks to the common room; the session takes each voice frame, key and SFU
 * request to the small MLS group of the voice room.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

async function portoLivre(): Promise<number> {
  const socket = createSocket("udp4")
  await new Promise<void>((pronto) => socket.bind(0, "127.0.0.1", pronto))
  const porto = socket.address().port
  await new Promise<void>((pronto) => socket.close(() => pronto()))
  return porto
}

const juntar = (room: string): Payload => ({ t: "voice.join", room, at: Date.now() }) as unknown as Payload
const sair = (room: string): Payload => ({ t: "voice.leave", room, at: Date.now() }) as unknown as Payload

/** The founder makes a voice room in the public room, as an admin does in the interface. */
async function salaDeVoz(ana: ContaDeTeste, sala: string): Promise<string> {
  const room = `voz-${Date.now().toString(36)}`
  await ana.session.upsertRoom(sala, { room, name: "Voz", kind: "voice", position: 100 })
  return room
}

describe("public room: voice rooms are small MLS groups", () => {
  it("join makes or joins the group; the key and the SFU are the group's; others see who is there; hang-up leaves", async () => {
    servidor = await levantarServidor({ sfuPort: await portoLivre(), salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 1000 } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana", "bruno", "carla"])
    const [ana, bruno, carla] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ate(() => contas.every((conta) => conta.session.salaPublica.juntos), "all in the public room")
    await ate(() => ana.session.serverCapabilities.includes("sfu"), "the server routes media")
    const room = await salaDeVoz(ana, s.sala)
    await ate(() => bruno.session.roomsOf(s.sala).some((sala) => sala.room === room), "Bruno sees the voice room")
    const grupo = moradaDaVozPublica(s.sala, room)

    const presencaNaCarla: string[] = []
    carla.session.on("voice", (evento) => {
      if (evento.channel === s.sala && evento.payload.t === "voice.join") presencaNaCarla.push(evento.from)
    })

    // Ana is first: she makes the group. Bruno joins it by its card.
    const epocasNaAna: string[] = []
    ana.session.on("epoch", (evento) => epocasNaAna.push(evento.channel))
    await ana.session.send(s.sala, juntar(room))
    expect(temGrupo(ana.vault.contents, grupo)).toBe(true)
    expect(ana.session.channels).not.toContain(grupo)
    await bruno.session.send(s.sala, juntar(room))
    expect(temGrupo(bruno.vault.contents, grupo)).toBe(true)
    await ate(() => ana.session.membersOf(grupo).includes(bruno.address), "Bruno is in Ana's group")
    // The call is in the public room, so the group's new epoch reaches it as the room's: Ana's
    // sender rekeys for Bruno. Heard as the group's, nobody joining later heard the first one (03/12/2026).
    await ate(() => epocasNaAna.includes(s.sala), "Ana hears the group's epoch as the public room's")
    expect(epocasNaAna).not.toContain(grupo)

    // The media key is the group's: both sides derive the same key for Ana's leaf.
    await ate(async () => {
      const deAna = await ana.session.mediaKey(s.sala, ana.address)
      const deBruno = await bruno.session.mediaKey(s.sala, ana.address)
      return deAna !== null && deBruno !== null && JSON.stringify(deAna) === JSON.stringify(deBruno)
    }, "the same media key on both sides")
    // Carla, outside the call, has no key and no group, but sees who is in the room.
    expect(await carla.session.mediaKey(s.sala, ana.address)).toBeNull()
    expect(temGrupo(carla.vault.contents, grupo)).toBe(false)
    await ate(() => presencaNaCarla.includes(ana.address) && presencaNaCarla.includes(bruno.address), "Carla sees both in the voice room")

    // The SFU: the scope of the common room's voice room, seated through the group.
    const ambito = ambitoDaChamada(s.sala, room)
    await ana.session.sfuEntrarNoAmbito(s.sala, ambito, { tomar: true })
    await bruno.session.sfuEntrarNoAmbito(s.sala, ambito, { tomar: true })
    const transporte = await bruno.session.sfuCriarTransporte(s.sala, ambito, "envio")
    expect(transporte.id).toBeTruthy()

    // Hang-up: Bruno leaves the group, and Ana removes his leaf.
    await bruno.session.send(s.sala, sair(room))
    expect(temGrupo(bruno.vault.contents, grupo)).toBe(false)
    await ate(() => !ana.session.membersOf(grupo).includes(bruno.address), "Ana removed Bruno's leaf", 30_000)
    expect(await bruno.session.mediaKey(s.sala, ana.address)).toBeNull()

    // He comes back by the card Ana put after the removal.
    await bruno.session.send(s.sala, juntar(room))
    await ate(() => ana.session.membersOf(grupo).includes(bruno.address), "Bruno is back in the group", 30_000)
  }, 120_000)

  it("one call per account: the phone takes the call; the computer hears it as the public room", async () => {
    servidor = await levantarServidor({ sfuPort: await portoLivre(), salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 1000 } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana"])
    const [ana] = contas as [ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos, "Ana in the public room")
    const telemovel = await emparelharAparelho(ana)
    contas.push(telemovel)
    await ate(() => telemovel.session.salaPublica.juntos, "the phone in the public room", 30_000)
    await ate(() => ana.session.serverCapabilities.includes("sfu") && telemovel.session.serverCapabilities.includes("sfu"), "the server routes media")
    const room = await salaDeVoz(ana, s.sala)
    await ate(() => telemovel.session.roomsOf(s.sala).some((sala) => sala.room === room), "the phone sees the voice room")
    const avisos: SfuAviso[] = []
    ana.session.on("sfu", (aviso) => avisos.push(aviso))
    const ambito = ambitoDaChamada(s.sala, room)
    await ana.session.send(s.sala, juntar(room))
    await ana.session.sfuEntrarNoAmbito(s.sala, ambito, { tomar: true })
    await telemovel.session.send(s.sala, juntar(room))
    await telemovel.session.sfuEntrarNoAmbito(s.sala, ambito, { tomar: true })
    await ate(() => avisos.some((aviso) => aviso.t === "scope.closed" && aviso.channel === s.sala && aviso.scope === ambito), "the computer is told, on the public room")
  }, 120_000)

  it("a ban takes the account out of the voice group on the server; what it still sends there goes nowhere", async () => {
    servidor = await levantarServidor({ sfuPort: await portoLivre(), salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 1000 } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos && bruno.session.salaPublica.juntos, "both in the public room")
    const room = await salaDeVoz(ana, s.sala)
    await ate(() => bruno.session.roomsOf(s.sala).some((sala) => sala.room === room), "Bruno sees the voice room")
    const grupo = moradaDaVozPublica(s.sala, room)
    const deBruno: string[] = []
    ana.session.on("voice", (evento) => {
      if (evento.from === bruno.address) deBruno.push(evento.payload.t)
    })
    await ana.session.send(s.sala, juntar(room))
    await bruno.session.send(s.sala, juntar(room))
    await ate(() => s.enclave.store.isSubscribed(grupo, bruno.address), "Bruno subscribed to the group")
    // Ana heard him join (from the group and from the room) before the ban.
    await ate(() => deBruno.includes("voice.join"), "Ana heard Bruno join")
    await new Promise((resolve) => setTimeout(resolve, 500))
    await ana.session.banFromCommonRoom(bruno.address)
    await ate(() => !s.enclave.store.isSubscribed(grupo, bruno.address), "the server took Bruno out of the group")
    expect(s.enclave.salaPublica?.ehVoz(grupo)).toBe(true)
    // What he still sends to the group goes nowhere: the server drops it.
    deBruno.length = 0
    await bruno.session.send(s.sala, juntar(room)).catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(deBruno).toEqual([])
  }, 120_000)

  it("a move between voice rooms: an order in the public room; only a mover's counts; the moved one leaves one group and joins the other", async () => {
    servidor = await levantarServidor({ sfuPort: await portoLivre(), salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 1000 } })
    const s = servidor
    contas = await contasDeTeste(s, ["ana", "bruno", "carla"])
    const [ana, bruno, carla] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ate(() => contas.every((conta) => conta.session.salaPublica.juntos), "all in the public room")
    const a = await salaDeVoz(ana, s.sala)
    const b = `${a}-b`
    await ana.session.upsertRoom(s.sala, { room: b, name: "Voz B", kind: "voice", position: 200 })
    await ate(() => [bruno, carla].every((conta) => conta.session.roomsOf(s.sala).some((sala) => sala.room === b)), "both voice rooms known")

    // Bruno's client obeys a move as the call engine does: leave the room, join the other.
    const ordens: { from: string; room: string }[] = []
    let obeyed: Promise<unknown> = Promise.resolve()
    bruno.session.on("voice", (evento) => {
      if (evento.channel !== s.sala || evento.payload.t !== "voice.move" || evento.payload.subject !== bruno.address) return
      ordens.push({ from: evento.from, room: evento.payload.room })
      obeyed = bruno.session.send(s.sala, sair(a)).then(() => bruno.session.send(s.sala, juntar(evento.payload.room as string)))
    })
    await bruno.session.send(s.sala, juntar(a))
    expect(temGrupo(bruno.vault.contents, moradaDaVozPublica(s.sala, a))).toBe(true)

    // Carla has no `mover`: the core refuses, and an order she forces anyway is dropped by Bruno's client.
    await expect(carla.session.moveVoice(s.sala, bruno.address, b, a)).rejects.toThrow("you may not move")
    await carla.session.send(s.sala, { t: "voice.move", subject: bruno.address, room: b, de: a, at: Date.now() } as unknown as Payload)

    // The founder moves him: the call resolves on the server's receipt, and Bruno ends in B.
    await ana.session.moveVoice(s.sala, bruno.address, b, a)
    await ate(() => ordens.length > 0, "Bruno gets the order")
    expect(ordens).toEqual([{ from: ana.address, room: b }])
    await ate(
      () => temGrupo(bruno.vault.contents, moradaDaVozPublica(s.sala, b)) && !temGrupo(bruno.vault.contents, moradaDaVozPublica(s.sala, a)),
      "Bruno is in B's group and out of A's",
      30_000,
    )
    // He is in the group before his `voice.join` has gone out: ending here cut the line under it.
    await obeyed
  }, 120_000)
})

