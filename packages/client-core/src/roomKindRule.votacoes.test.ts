import { describe, expect, it } from "vitest"
import type { Payload } from "@enclave/protocol"
import { ERRO_VOTACAO_FORA_DA_SALA, RoomKindRule, type RoomKindPort, type RoomRecord } from "./roomKindRule.js"

/**
 * Polls only in polls rooms (12/2026), on a port without a session.
 *
 * A poll lives only in a room with `layout: "polls"`. This app refuses to send
 * one anywhere else (a text room, the default room, a direct conversation), and
 * a receiver reads one that arrives anywhere else as its body, from the cut
 * minute on. Before the cut, an old poll keeps its card.
 */

const CANAL = "!canal:casa.pt"
const SEM_SALAS = "!novo:casa.pt"
const DIRECTA = "!directa:casa.pt"
const ANA = "@ana:casa.pt"
const CARLA = "@carla:casa.pt"
const CORTE_SALAS = 1_000
const CORTE_VOTACOES = 5_000

const sala = (room: string, at: number, layout?: string, por = ANA): RoomRecord & { room: string } => ({
  room,
  at,
  seq: at,
  por,
  payload: { t: "channel.meta", room, name: room, kind: "text", updatedAt: at, ...(layout ? { layout } : {}) },
})

function regra(opcoes: { guardadas?: Record<string, RoomRecord>; pendentes?: (RoomRecord & { room: string })[]; agoraMinuto?: number } = {}) {
  const registos: { detalhe: string; codigo: string | undefined }[] = []
  const porta: RoomKindPort = {
    isDirect: (canal) => canal === DIRECTA,
    storedRooms: (canal) => (canal === CANAL ? opcoes.guardadas : undefined),
    pendingRooms: (canal) => (canal === CANAL ? (opcoes.pendentes ?? []) : []),
    mayManageRooms: (_canal, quem) => quem === ANA,
    sinceMinute: () => CORTE_SALAS,
    pollsSinceMinute: () => CORTE_VOTACOES,
    now: () => (opcoes.agoraMinuto ?? CORTE_VOTACOES + 10) * 60_000,
    dropped: (_canal, detalhe, codigo) => registos.push({ detalhe, codigo }),
  }
  return { regra: new RoomKindRule(porta), registos }
}

const guardadas = {
  votos: sala("votos", 1, "polls"),
  geral: sala("geral", 1),
  tickets: sala("tickets", 1, "tickets"),
}

const votacao = (room?: string): Payload =>
  ({
    t: "message",
    id: "v1",
    sentAt: 1,
    body: "Jantar?\n1. Sim\n2. Não",
    attachments: [],
    links: [],
    mentions: [],
    poll: { question: "Jantar?", options: ["Sim", "Não"] },
    ...(room !== undefined ? { room } : {}),
  }) as unknown as Payload

const mensagem = (room?: string): Payload =>
  ({ t: "message", id: "m1", sentAt: 1, body: "olá", attachments: [], links: [], mentions: [], ...(room !== undefined ? { room } : {}) }) as unknown as Payload

describe("layoutOf and isPollsRoom", () => {
  it("reads the stored layout; the default room and a room without one have none", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.layoutOf(CANAL, "votos")).toBe("polls")
    expect(r.layoutOf(CANAL, "tickets")).toBe("tickets")
    expect(r.layoutOf(CANAL, "geral")).toBeUndefined()
    expect(r.layoutOf(CANAL, "")).toBeUndefined()
    expect(r.isPollsRoom(CANAL, "votos")).toBe(true)
    expect(r.isPollsRoom(CANAL, "geral")).toBe(false)
    expect(r.isPollsRoom(CANAL, "")).toBe(false)
    expect(r.isPollsRoom(DIRECTA, "")).toBe(false)
  })

  it("counts a pending declaration of the same catch-up page that wins by stamp", () => {
    const { regra: r } = regra({ guardadas, pendentes: [sala("nova", 7, "polls")] })
    expect(r.isPollsRoom(CANAL, "nova")).toBe(true)
    const { regra: r2 } = regra({ guardadas, pendentes: [sala("votos", 0, undefined)] })
    expect(r2.isPollsRoom(CANAL, "votos")).toBe(true)
    const { regra: r3 } = regra({ guardadas, pendentes: [sala("votos", 9, undefined)] })
    expect(r3.isPollsRoom(CANAL, "votos")).toBe(false)
  })
})

describe("refusalOnSend: a poll only in a polls room", () => {
  it("refuses a poll in a text room, the default room, a ticket room and a direct conversation", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.refusalOnSend(CANAL, votacao("geral"))).toBe(ERRO_VOTACAO_FORA_DA_SALA)
    expect(r.refusalOnSend(CANAL, votacao())).toBe(ERRO_VOTACAO_FORA_DA_SALA)
    expect(r.refusalOnSend(CANAL, votacao("tickets"))).toBe(ERRO_VOTACAO_FORA_DA_SALA)
    expect(r.refusalOnSend(DIRECTA, votacao())).toBe(ERRO_VOTACAO_FORA_DA_SALA)
    // A channel with no rooms yet has no polls room either.
    expect(r.refusalOnSend(SEM_SALAS, votacao())).toBe(ERRO_VOTACAO_FORA_DA_SALA)
  })

  it("lets a poll into a polls room, and plain text everywhere it went before", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.refusalOnSend(CANAL, votacao("votos"))).toBeNull()
    // A comment is a plain message in the polls room (a reply to the poll).
    expect(r.refusalOnSend(CANAL, mensagem("votos"))).toBeNull()
    expect(r.refusalOnSend(CANAL, mensagem("geral"))).toBeNull()
    expect(r.refusalOnSend(DIRECTA, mensagem())).toBeNull()
  })

  it("is judged on send whatever the clock says: this app never writes across the rule", () => {
    const { regra: r } = regra({ guardadas, agoraMinuto: CORTE_VOTACOES - 100 })
    expect(r.refusalOnSend(CANAL, votacao("geral"))).toBe(ERRO_VOTACAO_FORA_DA_SALA)
  })
})

describe("pollOutOfPlace: the receiver decides", () => {
  it("from the cut on, a poll outside a polls room is out of place, with a log line of its own", () => {
    const { regra: r, registos } = regra({ guardadas })
    expect(r.pollOutOfPlace(CANAL, CARLA, votacao("geral"), CORTE_VOTACOES)).toBe(true)
    expect(r.pollOutOfPlace(CANAL, CARLA, votacao(), CORTE_VOTACOES + 1)).toBe(true)
    expect(r.pollOutOfPlace(DIRECTA, CARLA, votacao(), CORTE_VOTACOES + 1)).toBe(true)
    expect(registos).toHaveLength(3)
    expect(registos.every((registo) => registo.codigo === "poll-outside-polls-room")).toBe(true)
  })

  it("a poll in a polls room, and any message without a poll, are in place", () => {
    const { regra: r, registos } = regra({ guardadas })
    expect(r.pollOutOfPlace(CANAL, ANA, votacao("votos"), CORTE_VOTACOES + 1)).toBe(false)
    expect(r.pollOutOfPlace(CANAL, ANA, mensagem("geral"), CORTE_VOTACOES + 1)).toBe(false)
    expect(registos).toHaveLength(0)
  })

  it("before the cut, an old poll keeps its card where it is (no data loss)", () => {
    const { regra: r } = regra({ guardadas })
    expect(r.pollOutOfPlace(CANAL, CARLA, votacao("geral"), CORTE_VOTACOES - 1)).toBe(false)
    expect(r.pollOutOfPlace(DIRECTA, CARLA, votacao(), CORTE_VOTACOES - 1)).toBe(false)
  })

  it("no server minute: this device's clock decides", () => {
    expect(regra({ guardadas, agoraMinuto: CORTE_VOTACOES - 1 }).regra.pollOutOfPlace(CANAL, CARLA, votacao("geral"))).toBe(false)
    expect(regra({ guardadas, agoraMinuto: CORTE_VOTACOES + 1 }).regra.pollOutOfPlace(CANAL, CARLA, votacao("geral"))).toBe(true)
  })

  it("a port without a polls cut uses the protocol's release-day minute", () => {
    const porta: RoomKindPort = {
      isDirect: () => false,
      storedRooms: () => guardadas,
      pendingRooms: () => [],
      mayManageRooms: () => true,
      sinceMinute: () => CORTE_SALAS,
      now: () => 0,
      dropped: () => {},
    }
    const r = new RoomKindRule(porta)
    // Minute zero is long before the release day: not judged.
    expect(r.pollOutOfPlace(CANAL, CARLA, votacao("geral"), 0)).toBe(false)
  })
})

describe("layout with authority (12/2026): only someone who may manage rooms sets or changes it", () => {
  const proximo = (payload: Record<string, unknown>): Record<string, unknown> => structuredClone(payload)

  it("a pending declaration from someone without the power does not change the layout this device reads", () => {
    const forjada = sala("geral", 9, "polls", CARLA)
    expect(regra({ guardadas, pendentes: [forjada] }).regra.isPollsRoom(CANAL, "geral")).toBe(false)
    const tirada = sala("votos", 9, undefined, CARLA)
    expect(regra({ guardadas, pendentes: [tirada] }).regra.isPollsRoom(CANAL, "votos")).toBe(true)
    // With the power, it changes.
    expect(regra({ guardadas, pendentes: [sala("geral", 9, "polls", ANA)] }).regra.isPollsRoom(CANAL, "geral")).toBe(true)
  })

  it("the record to store keeps the stored layout (or none) against a sender without the power", () => {
    const { regra: r } = regra({ guardadas })
    const forjada = sala("geral", 9, "polls", CARLA).payload as Record<string, unknown>
    const guardar = proximo(forjada)
    r.keepRoomAuthority(guardar, CANAL, guardadas.geral, forjada, CARLA)
    expect(guardar["layout"]).toBeUndefined()

    const tirada = sala("votos", 9, undefined, CARLA).payload as Record<string, unknown>
    const guardar2 = proximo(tirada)
    r.keepRoomAuthority(guardar2, CANAL, guardadas.votos, tirada, CARLA)
    expect(guardar2["layout"]).toBe("polls")

    // A new room from someone without the power: no layout.
    const nova = sala("nova", 9, "polls", CARLA).payload as Record<string, unknown>
    const guardar3 = proximo(nova)
    r.keepRoomAuthority(guardar3, CANAL, undefined, nova, CARLA)
    expect(guardar3["layout"]).toBeUndefined()
  })

  it("with the power, the layout and the kind are the incoming ones", () => {
    const { regra: r } = regra({ guardadas })
    const legitima = { ...(sala("geral", 9, "polls", ANA).payload as Record<string, unknown>) }
    const guardar = proximo(legitima)
    r.keepRoomAuthority(guardar, CANAL, guardadas.geral, legitima, ANA)
    expect(guardar["layout"]).toBe("polls")
    expect(guardar["kind"]).toBe("text")
  })

  it("the kind follows the same rule (what kindToStore did)", () => {
    const { regra: r } = regra({ guardadas })
    const forjada = { ...(sala("geral", 9, undefined, CARLA).payload as Record<string, unknown>), kind: "voice" }
    const guardar = proximo(forjada)
    r.keepRoomAuthority(guardar, CANAL, guardadas.geral, forjada, CARLA)
    expect(guardar["kind"]).toBe("text")
  })
})
