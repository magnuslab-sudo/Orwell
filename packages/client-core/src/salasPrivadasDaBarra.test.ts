import { describe, expect, it } from "vitest"
import { salasPrivadasDaBarra } from "./salasPrivadasDaBarra.js"

/**
 * The sidebar list of private rooms keeps each room's layout (12/2026).
 *
 * Without it a private Tickets room, made or only reserved, drew as a chat room:
 * the ticket board never opened, and the room could not take a ticket.
 */
describe("salasPrivadasDaBarra", () => {
  it("leva o layout das salas feitas e das reservadas", () => {
    const sessao = {
      salasPrivadas: {
        filhosDe: () => ["!feita:casa.pt"],
        adiadosDe: () => [{ filho: "!reservada:casa.pt", salas: [{ room: "t-b", name: "balcao", kind: "text" as const, position: 2, layout: "tickets" }] }],
      },
      roomsOf: () => [{ room: "t-a", name: "suporte", category: "", kind: "text" as const, position: 1, layout: "tickets" }],
    }
    const salas = salasPrivadasDaBarra(sessao, "!pai:casa.pt")
    expect(salas.map((sala) => [sala.room, sala.layout])).toEqual([
      ["t-a", "tickets"],
      ["t-b", "tickets"],
    ])
  })

  it("uma sala de conversa não ganha layout", () => {
    const sessao = {
      salasPrivadas: { filhosDe: () => [], adiadosDe: () => [{ filho: "!r:casa.pt", salas: [{ room: "geral", name: "geral" }] }] },
      roomsOf: () => [],
    }
    expect(salasPrivadasDaBarra(sessao, "!pai:casa.pt")[0]).not.toHaveProperty("layout")
  })
})
