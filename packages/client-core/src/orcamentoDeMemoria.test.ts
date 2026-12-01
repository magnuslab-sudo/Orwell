import { afterEach, describe, expect, it } from "vitest"
import { definirPerfilDeMemoria, orcamentoDeMemoria, OrcamentoDeMemoria, PERFIS_DE_MEMORIA } from "./orcamentoDeMemoria.js"

afterEach(() => {
  definirPerfilDeMemoria("computador")
})

describe("the memory budget (A-082)", () => {
  it("reservations over the phone profile are refused, and nothing is half reserved", () => {
    const o = new OrcamentoDeMemoria("telemovel")
    expect(o.reservar("videos", 25 * 1024 * 1024)).toBe(true)
    // A second video does not fit a phone's one-video cap.
    expect(o.reservar("videos", 1)).toBe(false)
    expect(o.uso().porDono.videos).toBe(25 * 1024 * 1024)
    // The total holds across subsystems: each within its cap, the sum not.
    const p = new OrcamentoDeMemoria("telemovel", { total: 100, tectos: { ...PERFIS_DE_MEMORIA.telemovel.tectos } })
    expect(p.reservar("retidas", 60)).toBe(true)
    expect(p.reservar("cache", 50)).toBe(false)
    expect(p.reservar("cache", 40)).toBe(true)
    expect(p.uso()).toMatchObject({ total: 100, recusas: 1, porDono: { retidas: 60, cache: 40 } })
  })

  it("the desktop keeps today's caps", () => {
    const o = new OrcamentoDeMemoria("computador")
    expect(o.tecto("videos")).toBe(4 * 25 * 1024 * 1024)
    expect(o.tecto("descomprimido")).toBe(64 * 1024 * 1024)
    expect(o.reservar("grupos", 2_000_000_000)).toBe(true)
  })

  it("releasing gives room back, never below zero", () => {
    const o = new OrcamentoDeMemoria("telemovel")
    o.reservar("montagens", 10)
    o.libertar("montagens", 50)
    expect(o.uso().total).toBe(0)
    expect(o.reservar("montagens", 25 * 1024 * 1024)).toBe(true)
  })

  it("the app sets the profile once for the process", () => {
    expect(orcamentoDeMemoria().perfil).toBe("computador")
    definirPerfilDeMemoria("telemovel")
    expect(orcamentoDeMemoria().tecto("descomprimido")).toBe(8 * 1024 * 1024)
  })
})
