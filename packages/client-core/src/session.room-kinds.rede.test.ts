import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { mensagemAEnviar } from "./mensagemAEnviar.js"
// The harness server, for real, on an ephemeral port.
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
// From `dist`, like the harness sessions: the same `Session` class, so the static below reaches them.
import {
  entradasDoCanal,
  ERRO_CHAMADA_NA_SALA_DE_TEXTO,
  ERRO_TEXTO_NA_SALA_DE_VOZ,
  Session,
} from "@enclave/client-core"
import type { Payload } from "@enclave/protocol"

/**
 * Voice rooms are voice only, text rooms text only, at protocol level (1.4.0,
 * decision 3), between real clients on a real server.
 *
 * Ana founds the channel and makes a voice room and a text room. Carla is a
 * plain member. An honest app refuses to send across the rule. Carla's altered
 * app skips its own gate (`roomRefusal` answers null), and the question is on
 * the other side of the wire: do Ana and Bruno drop it, from the cut minute on,
 * and keep it before? And can Carla, who may not manage rooms, flip the voice
 * room to text with a forged `channel.meta`?
 *
 * The real server stamps today's minute, and today is before the provisional
 * cut (`ROOM_KINDS_SPLIT_SINCE_MINUTE`): each test sets the cut and the last
 * puts it back.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const corteOriginal = Session.ROOM_KINDS_SPLIT_SINCE_MINUTE
const DEPOIS_DO_CORTE = 0
const ANTES_DO_CORTE = Number.MAX_SAFE_INTEGER

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(abertas.splice(0))
  Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = corteOriginal
})

afterAll(async () => {
  Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = corteOriginal
  await servidor?.fechar()
})

const linha = (id: string, corpo: string, room?: string): Payload =>
  mensagemAEnviar(corpo, room, undefined, { id, sentAt: Date.now() }) as unknown as Payload

const entrarNaVoz = (room?: string): Payload =>
  ({ t: "voice.join", at: Date.now(), video: false, sframe: false, alone: true, joinId: crypto.randomUUID(), ...(room !== undefined ? { room } : {}) }) as unknown as Payload

/** Message `id` in this account's vault, whatever the interface draws. */
const noCofre = (conta: ContaDeTeste, canal: string, id: string): boolean =>
  entradasDoCanal(conta.vault.contents, canal).some((entrada) => entrada.payload.t === "message" && entrada.payload["id"] === id)

/** A channel of three, with a voice room `voz` and a text room `texto` known to all. */
async function canalComSalas(): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; carla: ContaDeTeste; canal: string }> {
  const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])
  abertas.push(ana!, bruno!, carla!)
  const canal = await canalComTodos(servidor, ana!, [bruno!, carla!])
  await ana!.session.upsertRoom(canal, { room: "voz", name: "voz", kind: "voice", position: 100 })
  await ana!.session.upsertRoom(canal, { room: "texto", name: "texto", kind: "text", position: 200 })
  for (const conta of [ana!, bruno!, carla!]) {
    await ate(
      () => conta.session.roomKindOf(canal, "voz") === "voice" && conta.session.roomKindOf(canal, "texto") === "text",
      `${conta.nome} conhece as duas salas`,
      30_000,
    )
  }
  return { ana: ana!, bruno: bruno!, carla: carla!, canal }
}

/** The call announcements this account hears live, by room. */
function ouvirVoz(conta: ContaDeTeste, canal: string): string[] {
  const salas: string[] = []
  conta.session.on("voice", (evento) => {
    if (evento.channel !== canal || evento.payload.t !== "voice.join") return
    salas.push(typeof evento.payload.room === "string" ? evento.payload.room : "")
  })
  return salas
}

describe("salas de voz só voz, salas de texto só texto, entre clientes reais", () => {
  it("depois do corte: quem envia recusa, quem recebe descarta, e o texto e a voz certos passam", async () => {
    Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = DEPOIS_DO_CORTE
    const { ana, bruno, carla, canal } = await canalComSalas()
    const vozDaAna = ouvirVoz(ana, canal)
    const vozDoBruno = ouvirVoz(bruno, canal)

    // The honest app refuses both ways, with the errors the interface maps.
    await expect(carla.session.send(canal, linha("carla-honesta-01", "olá", "voz"))).rejects.toThrow(ERRO_TEXTO_NA_SALA_DE_VOZ)
    await expect(carla.session.send(canal, entrarNaVoz("texto"))).rejects.toThrow(ERRO_CHAMADA_NA_SALA_DE_TEXTO)
    // The default room of a community is its text room: no channel call there.
    await expect(carla.session.send(canal, entrarNaVoz())).rejects.toThrow(ERRO_CHAMADA_NA_SALA_DE_TEXTO)
    expect(carla.session.roomTakesCalls(canal, "texto")).toBe(false)
    expect(carla.session.roomTakesCalls(canal, "voz")).toBe(true)

    // Carla's altered app skips its own gate.
    carla.session.roomRefusal = () => null
    await carla.session.send(canal, linha("carla-forjada-01", "texto na sala de voz", "voz"))
    await carla.session.send(canal, entrarNaVoz("texto"))
    await carla.session.send(canal, entrarNaVoz())
    // Then what the rule lets through, as the marks that the rest has been read.
    await carla.session.send(canal, entrarNaVoz("voz"))
    await carla.session.send(canal, linha("carla-certa-01", "texto na sala de texto", "texto"))

    for (const [conta, voz] of [
      [ana, vozDaAna],
      [bruno, vozDoBruno],
    ] as const) {
      await ate(() => noCofre(conta, canal, "carla-certa-01"), `${conta.nome} recebe a mensagem certa`, 30_000)
      await ate(() => voz.includes("voz"), `${conta.nome} ouve a entrada na sala de voz`, 30_000)
      expect(noCofre(conta, canal, "carla-forjada-01")).toBe(false)
      expect(voz).toEqual(["voz"])
      expect(conta.avisos.filter((codigo) => codigo === "wrong-kind-dropped").length).toBeGreaterThanOrEqual(3)
    }
    // Carla's own line stays only with her: the old-client situation the plan accepts.
    expect(noCofre(carla, canal, "carla-forjada-01")).toBe(true)
  }, 300_000)

  it("antes do corte: o texto escrito numa sala de voz fica guardado (escondido pela interface); depois do corte, cai", async () => {
    Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = ANTES_DO_CORTE
    const { ana, bruno, carla, canal } = await canalComSalas()
    carla.session.roomRefusal = () => null

    await carla.session.send(canal, linha("antes-01", "escrito antes do corte", "voz"))
    for (const conta of [ana, bruno]) {
      await ate(() => noCofre(conta, canal, "antes-01"), `${conta.nome} guarda o que veio antes do corte`, 30_000)
    }

    // The cut passes. What was kept stays; what comes now falls.
    Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = DEPOIS_DO_CORTE
    await carla.session.send(canal, linha("depois-01", "escrito depois do corte", "voz"))
    await carla.session.send(canal, linha("marca-01", "marca", "texto"))
    for (const conta of [ana, bruno]) {
      await ate(() => noCofre(conta, canal, "marca-01"), `${conta.nome} recebe a marca`, 30_000)
      expect(noCofre(conta, canal, "depois-01")).toBe(false)
      expect(noCofre(conta, canal, "antes-01")).toBe(true)
    }
  }, 300_000)

  it("um channel.meta forjado por quem não gere salas não vira a sala de voz em texto", async () => {
    Session.ROOM_KINDS_SPLIT_SINCE_MINUTE = DEPOIS_DO_CORTE
    const { ana, bruno, carla, canal } = await canalComSalas()
    expect(carla.session.may(canal, "gerirsalas")).toBe(false)

    // Carla's altered app republishes the voice room as text, newer than Ana's.
    const forjada = {
      t: "channel.meta",
      room: "voz",
      name: "voz-forjada",
      category: "",
      kind: "text",
      position: 100,
      closed: false,
      removed: false,
      updatedAt: Date.now() + 60_000,
    } as unknown as Payload
    carla.session.roomRefusal = () => null
    await carla.session.send(canal, forjada)
    await carla.session.send(canal, linha("marca-da-forja-01", "marca", "texto"))
    for (const conta of [ana, bruno]) await ate(() => noCofre(conta, canal, "marca-da-forja-01"), `${conta.nome} já julgou a declaração`, 30_000)
    for (const conta of [ana, bruno]) {
      // Nothing of the statement counts: since 1.4.20 the name does not pass either (P-1).
      expect(conta.session.roomsOf(canal).some((sala) => sala.name === "voz-forjada")).toBe(false)
      expect(conta.session.roomKindOf(canal, "voz")).toBe("voice")
      expect(conta.session.roomsOf(canal).find((sala) => sala.room === "voz")?.kind).toBe("voice")
    }

    // And text in that room still falls on the honest side.
    await carla.session.send(canal, linha("depois-da-forja-01", "agora já é texto?", "voz"))
    await carla.session.send(canal, linha("marca-02", "marca", "texto"))
    for (const conta of [ana, bruno]) {
      await ate(() => noCofre(conta, canal, "marca-02"), `${conta.nome} recebe a marca`, 30_000)
      expect(noCofre(conta, canal, "depois-da-forja-01")).toBe(false)
    }

    // Ana manages rooms: her change of kind is a real change, for everyone.
    await ana.session.upsertRoom(canal, { room: "voz", name: "agora-texto", kind: "text", position: 100 })
    for (const conta of [ana, bruno, carla]) {
      await ate(() => conta.session.roomKindOf(canal, "voz") === "text", `${conta.nome} vê a mudança da Ana`, 30_000)
    }
  }, 300_000)
})
