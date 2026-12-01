import { describe, expect, it } from "vitest"
import { resolverDestino } from "./destino.js"
import type { CanalListado } from "./servidorLocal.js"

const canais: CanalListado[] = [
  {
    channel: "!um:exemplo.pt",
    name: "Equipa",
    rooms: [
      { room: "r-geral", name: "geral", kind: "text" },
      { room: "r-voz", name: "Voz", kind: "voice" },
    ],
  },
  { channel: "!dois:exemplo.pt", name: "Gémeos", rooms: [] },
  { channel: "!tres:exemplo.pt", name: "gémeos", rooms: [] },
]

const status = (f: () => unknown): number | undefined => {
  try {
    f()
  } catch (erro) {
    return (erro as { status?: number }).status
  }
  return undefined
}

describe("where a post goes", () => {
  it("by address or by name, without case; no room is the default room", () => {
    expect(resolverDestino(canais, "!um:exemplo.pt")).toEqual({ canal: "!um:exemplo.pt" })
    expect(resolverDestino(canais, "equipa")).toEqual({ canal: "!um:exemplo.pt" })
  })

  it("a room by id or by name", () => {
    expect(resolverDestino(canais, "Equipa", "r-geral")).toEqual({ canal: "!um:exemplo.pt", sala: "r-geral" })
    expect(resolverDestino(canais, "Equipa", "GERAL")).toEqual({ canal: "!um:exemplo.pt", sala: "r-geral" })
  })

  it("refuses what it cannot place exactly", () => {
    expect(status(() => resolverDestino(canais, "Outra"))).toBe(404)
    expect(status(() => resolverDestino(canais, "gémeos"))).toBe(409)
    expect(resolverDestino(canais, "!tres:exemplo.pt")).toEqual({ canal: "!tres:exemplo.pt" })
    expect(status(() => resolverDestino(canais, "Equipa", "nada"))).toBe(404)
    expect(status(() => resolverDestino(canais, "Equipa", "voz"))).toBe(400)
  })
})
