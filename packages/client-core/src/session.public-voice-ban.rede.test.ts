import { ambitoDaChamada, CAPACIDADE_COFRE_CIFRADO, moradaDaVozPublica, toBase64, type Payload, type ServerFrame } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { createSocket } from "node:dgram"
import { afterEach, describe, expect, it } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  Cliente,
  COMMIT_DEPOIS_DO_ECO,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import type { SfuAviso } from "@enclave/client-core"

/**
 * A ban in a public voice room (1.4.7, gateway audit G4).
 *
 * The ban takes the account out of the call on the server, at once: its
 * producers close for everyone in the call. And a banned account cannot come
 * back to the call, the voice group's vault or its card by another door: a
 * Welcome row for the voice group (an honest old client may send one) is not a
 * way around the ban.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []
const crus: Cliente[] = []

afterEach(async () => {
  for (const cliente of crus.splice(0)) cliente.fechar()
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

const VOZ = {
  codecs: [{ mimeType: "audio/opus", payloadType: 100, clockRate: 48000, channels: 2, parameters: { usedtx: 1 }, rtcpFeedback: [] }],
  headerExtensions: [],
  encodings: [{ ssrc: 4242 }],
  rtcp: { cname: "test" },
}

/** The next answer of one of `tipos`, skipping what else arrives. */
async function resposta(cliente: Cliente, tipos: ServerFrame["t"][]): Promise<ServerFrame> {
  for (let i = 0; i < 200; i++) {
    const frame = await cliente.proximo()
    if (tipos.includes(frame.t)) return frame
    if (frame.t === "error" && frame.code === "timeout") break
  }
  throw new Error(`no ${tipos.join(" or ")}`)
}

describe("public voice room: a ban (1.4.7, G4)", () => {
  it("the ban closes the banned account's producers in the live call; a Welcome row does not let it back into the call, the vault or the card", async () => {
    servidor = await levantarServidor({ sfuPort: await portoLivre(), salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
    const s = servidor
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos && bruno.session.salaPublica.juntos, "both in the public room")
    await ate(() => ana.session.serverCapabilities.includes("sfu") && bruno.session.serverCapabilities.includes("sfu"), "the server routes media")
    const room = `voz-${Date.now().toString(36)}`
    await ana.session.upsertRoom(s.sala, { room, name: "Voz", kind: "voice", position: 100 })
    await ate(() => bruno.session.roomsOf(s.sala).some((sala) => sala.room === room), "Bruno sees the voice room")
    const grupo = moradaDaVozPublica(s.sala, room)
    const ambito = ambitoDaChamada(s.sala, room)

    const avisos: SfuAviso[] = []
    ana.session.on("sfu", (aviso) => avisos.push(aviso))
    await ana.session.send(s.sala, juntar(room))
    await bruno.session.send(s.sala, juntar(room))
    await ate(() => s.enclave.store.isSubscribed(grupo, bruno.address), "Bruno subscribed to the voice group")
    await ana.session.sfuEntrarNoAmbito(s.sala, ambito, { tomar: true })
    await bruno.session.sfuEntrarNoAmbito(s.sala, ambito, { tomar: true })
    const envio = await bruno.session.sfuCriarTransporte(s.sala, ambito, "envio")
    const produtor = await bruno.session.sfuProduzir(envio.id, "audio", VOZ, "microfone")
    await ate(() => avisos.some((aviso) => aviso.t === "producer.new" && aviso.producer === produtor), "Ana hears Bruno's producer")

    await ana.session.banFromCommonRoom(bruno.address)
    await ate(() => !s.enclave.store.isSubscribed(grupo, bruno.address), "the server took Bruno out of the voice group")
    // (a) The live call: Bruno's producer closes for Ana, without Bruno doing anything.
    const fechou = await ate(() => avisos.some((aviso) => aviso.t === "producer.closed" && aviso.producer === produtor), "Bruno's producer closed for Ana", 10_000).then(
      () => true,
      () => false,
    )
    expect.soft(fechou, "Bruno's producer closed for Ana").toBe(true)

    // (b) Another door: a Welcome row for the voice group, sent by a member (as an old client may).
    const anaCrua = await Cliente.ligarComCadeia(s.url, ana.session.identity)
    crus.push(anaCrua)
    anaCrua.enviar({ t: "channel.send", channel: grupo, kind: "welcome", ciphertext: toBase64(randomBytes(64)), recipient: bruno.address })
    await anaCrua.ateAoPong()
    await ate(() => s.enclave.store.hasWelcomeFor(grupo, bruno.address), "a Welcome row for Bruno in the voice group")

    const brunoCru = await Cliente.ligarComCadeia(s.url, bruno.session.identity, { capacidades: [COMMIT_DEPOIS_DO_ECO, CAPACIDADE_COFRE_CIFRADO] })
    crus.push(brunoCru)
    brunoCru.enviar({ t: "sfu.scope.join", channel: grupo, scope: ambito, tomar: true, ref: "j" })
    expect.soft(await resposta(brunoCru, ["sfu.scope.joined", "sfu.error"])).toMatchObject({ t: "sfu.error", code: "sem-lugar" })
    brunoCru.enviar({ t: "cofre.put", escopo: `canal:${grupo}`, entradas: [{ chave: toBase64(randomBytes(16)), conteudo: toBase64(randomBytes(1024)) }], ref: "p" })
    expect.soft(await resposta(brunoCru, ["cofre.put.result", "cofre.rejected"])).toMatchObject({ t: "cofre.rejected", code: "cofre-sem-lugar" })
    brunoCru.enviar({ t: "cofre.get", escopo: `canal:${grupo}`, desdeVersao: 0, ref: "g" })
    expect(await resposta(brunoCru, ["cofre.entradas", "cofre.rejected"])).toMatchObject({ t: "cofre.rejected", code: "cofre-sem-lugar" })
  }, 120_000)
})
