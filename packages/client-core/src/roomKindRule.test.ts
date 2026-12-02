import { describe, expect, it } from "vitest"
import type { Payload } from "@enclave/protocol"
import { ERRO_CHAMADA_NA_SALA_DE_TEXTO, ERRO_TEXTO_NA_SALA_DE_VOZ, RoomKindRule, type RoomKindPort, type RoomRecord } from "./roomKindRule.js"

/**
 * The voice/text rule in the core (1.4.0, decision 3), on a port without a
 * session: what the session asks, with stored and pending room records.
 */

const CANAL = "!canal:casa.pt"
const DIRECTA = "!directa:casa.pt"
const ANA = "@ana:casa.pt"
const CARLA = "@carla:casa.pt"
const CORTE = 1_000

const sala = (room: string, kind: "text" | "voice", at: number, por = ANA): RoomRecord & { room: string } => ({
  room,
  at,
  seq: at,
  por,
  payload: { t: "channel.meta", room, name: room, kind, updatedAt: at },
})

function regra(opcoes: { guardadas?: Record<string, RoomRecord>; pendentes?: (RoomRecord & { room: string })[]; agora?: number } = {}) {
  const descartes: string[] = []
  const porta: RoomKindPort = {
    isDirect: (canal) => canal === DIRECTA,
    storedRooms: (canal) => (canal === CANAL ? opcoes.guardadas : undefined),
    pendingRooms: (canal) => (canal === CANAL ? (opcoes.pendentes ?? []) : []),
    // Ana manages rooms; Carla does not.
    mayManageRooms: (_canal, quem) => quem === ANA,
    sinceMinute: () => CORTE,
    now: () => opcoes.agora ?? (CORTE + 10) * 60_000,
    dropped: (_canal, detalhe) => descartes.push(detalhe),
  }
  return { regra: new RoomKindRule(porta), descartes }
}

const mensagem = (room?: string): Payload =>
  ({ t: "message", id: "m1", sentAt: 1, body: "olá", attachments: [], links: [], mentions: [], ...(room !== undefined ? { room } : {}) }) as unknown as Payload
const entrada = (room?: string): Payload => ({ t: "voice.join", at: 1, video: false, sframe: false, alone: true, ...(room !== undefined ? { room } : {}) }) as unknown as Payload

describe("kindOf", () => {
  it("reads the stored kind; the default room of a channel with rooms is text", () => {
    const { regra: r } = regra({ guardadas: { voz: sala("voz", "voice", 1), texto: sala("texto", "text", 1) } })
    expect(r.kindOf(CANAL, "voz")).toBe("voice")
    expect(r.kindOf(CANAL, "texto")).toBe("text")
    expect(r.kindOf(CANAL, "")).toBe("text")
    expect(r.kindOf(CANAL, "desconhecida")).toBeUndefined()
  })

  it("a channel with no rooms (a direct, a feed) has no kinds", () => {
    const { regra: r } = regra()
    expect(r.kindOf(CANAL, "")).toBeUndefined()
  })

  it("counts the declarations of the same catch-up page that wait for the write", () => {
    const { regra: r } = regra({ pendentes: [sala("voz", "voice", 5)] })
    expect(r.kindOf(CANAL, "voz")).toBe("voice")
    expect(r.kindOf(CANAL, "")).toBe("text")
  })

  it("a pending statement without authority does not flip the kind; one with authority does", () => {
    const forjada = { ...sala("voz", "text", 9, CARLA) }
    expect(regra({ guardadas: { voz: sala("voz", "voice", 1) }, pendentes: [forjada] }).regra.kindOf(CANAL, "voz")).toBe("voice")
    const legitima = { ...sala("voz", "text", 9, ANA) }
    expect(regra({ guardadas: { voz: sala("voz", "voice", 1) }, pendentes: [legitima] }).regra.kindOf(CANAL, "voz")).toBe("text")
  })

  it("an older pending statement loses by stamp", () => {
    expect(regra({ guardadas: { voz: sala("voz", "voice", 9) }, pendentes: [sala("voz", "text", 1)] }).regra.kindOf(CANAL, "voz")).toBe("voice")
  })
})

describe("refusalOnSend", () => {
  const guardadas = { voz: sala("voz", "voice", 1), texto: sala("texto", "text", 1) }

  it("refuses text in a voice room and a call in a text room, with the error the interface maps", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.refusalOnSend(CANAL, mensagem("voz"))).toBe(ERRO_TEXTO_NA_SALA_DE_VOZ)
    expect(r.refusalOnSend(CANAL, entrada("texto"))).toBe(ERRO_CHAMADA_NA_SALA_DE_TEXTO)
    expect(r.refusalOnSend(CANAL, entrada())).toBe(ERRO_CHAMADA_NA_SALA_DE_TEXTO)
    expect(r.refusalOnSend(CANAL, mensagem("texto"))).toBeNull()
    expect(r.refusalOnSend(CANAL, mensagem())).toBeNull()
    expect(r.refusalOnSend(CANAL, entrada("voz"))).toBeNull()
  })

  it("a direct conversation takes both", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.refusalOnSend(DIRECTA, entrada())).toBeNull()
    expect(r.refusalOnSend(DIRECTA, mensagem())).toBeNull()
    expect(r.takesCalls(DIRECTA, "")).toBe(true)
  })

  it("takesCalls: voice rooms and rooms not known yet", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.takesCalls(CANAL, "voz")).toBe(true)
    expect(r.takesCalls(CANAL, "texto")).toBe(false)
    expect(r.takesCalls(CANAL, "")).toBe(false)
    expect(r.takesCalls(CANAL, "desconhecida")).toBe(true)
  })
})

describe("dropsOnArrival", () => {
  const guardadas = { voz: sala("voz", "voice", 1), texto: sala("texto", "text", 1) }

  it("from the cut on, drops text in a voice room and a call in a text room, and says so in the log", () => {
    const { regra: r, descartes } = regra({ guardadas })
    expect(r.dropsOnArrival(CANAL, CARLA, mensagem("voz"), CORTE)).toBe(true)
    expect(r.dropsOnArrival(CANAL, CARLA, entrada("texto"), CORTE + 1)).toBe(true)
    expect(descartes).toHaveLength(2)
    expect(r.dropsOnArrival(CANAL, CARLA, mensagem("texto"), CORTE)).toBe(false)
    expect(r.dropsOnArrival(CANAL, CARLA, entrada("voz"), CORTE)).toBe(false)
  })

  it("before the cut, keeps it (the interface does not draw text in a voice room)", () => {
    const { regra: r, descartes } = regra({ guardadas })
    expect(r.dropsOnArrival(CANAL, CARLA, mensagem("voz"), CORTE - 1)).toBe(false)
    expect(r.dropsOnArrival(CANAL, CARLA, entrada("texto"), CORTE - 1)).toBe(false)
    expect(descartes).toHaveLength(0)
  })

  it("no server minute: this device's clock decides", () => {
    expect(regra({ guardadas, agora: (CORTE - 1) * 60_000 }).regra.dropsOnArrival(CANAL, CARLA, mensagem("voz"))).toBe(false)
    expect(regra({ guardadas, agora: CORTE * 60_000 }).regra.dropsOnArrival(CANAL, CARLA, mensagem("voz"))).toBe(true)
  })

  it("a room not known yet, and a direct, keep everything", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.dropsOnArrival(CANAL, CARLA, mensagem("desconhecida"), CORTE)).toBe(false)
    expect(r.dropsOnArrival(DIRECTA, CARLA, entrada(), CORTE)).toBe(false)
  })
})

describe("kindToStore", () => {
  it("keeps the stored kind against someone who may not manage rooms", () => {
    const { regra: r } = regra()
    const guardada = sala("voz", "voice", 1)
    expect(r.kindToStore(CANAL, guardada, sala("voz", "text", 9, CARLA).payload, CARLA)).toBe("voice")
    expect(r.kindToStore(CANAL, guardada, sala("voz", "text", 9, ANA).payload, ANA)).toBe("text")
    expect(r.kindToStore(CANAL, undefined, sala("voz", "voice", 9, CARLA).payload, CARLA)).toBe("voice")
  })
})
