import type { Payload } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { PRESENCA_VALIDA_MS } from "../call.js"
import { PRESENTE_NA_CHAMADA_MS, ToqueDaChamada } from "./toqueDaChamada.js"

const DM = "!dm:localhost"
const BRUNO = "@bruno:localhost"
const entra = (at: number, joinId = "j1"): Payload => ({ t: "voice.join", at, joinId, video: false, sframe: true }) as Payload
const SAI = { t: "voice.leave", at: 1 } as Payload

/** Send it, and say whether it rang. */
function envia(toque: ToqueDaChamada, payload: Payload, agora = Date.now()): boolean {
  const tocou = toque.toca(DM, payload, agora)
  toque.saiu(DM, payload)
  return tocou
}

describe("which call frame wakes the closed devices (D-4)", () => {
  it("the join rings once, and ten minutes of beats and answers ring nothing", () => {
    const toque = new ToqueDaChamada()
    const agora = Date.now()
    expect(envia(toque, entra(agora))).toBe(true)
    for (let i = 1; i <= 6; i++) expect(envia(toque, entra(agora + i * 100_000))).toBe(false)
    expect(envia(toque, { t: "voice.offer", to: BRUNO, sdp: "x" } as Payload)).toBe(false)
    expect(envia(toque, SAI)).toBe(false)
  })

  it("a call after another rings again", () => {
    const toque = new ToqueDaChamada()
    envia(toque, entra(1))
    envia(toque, SAI)
    expect(envia(toque, entra(2, "j2"))).toBe(true)
    // Also when the goodbye never left.
    expect(envia(toque, entra(3, "j3"))).toBe(true)
  })

  it("the ring sent again, refused or never out, still rings", () => {
    const toque = new ToqueDaChamada()
    // It never left: a new announcement of the same call.
    expect(toque.toca(DM, entra(1))).toBe(true)
    expect(envia(toque, entra(2))).toBe(true)
    // It left and the server refused it for rate: the same announcement.
    expect(envia(toque, entra(2))).toBe(true)
    expect(envia(toque, entra(3))).toBe(false)
  })

  it("who answers rings nobody, in this call or later in it", () => {
    const toque = new ToqueDaChamada()
    const agora = Date.now()
    toque.ouvi(DM, BRUNO, entra(agora, "dele"), agora)
    expect(envia(toque, entra(agora), agora)).toBe(false)
    toque.ouvi(DM, BRUNO, SAI, agora)
    expect(envia(toque, entra(agora + 1), agora)).toBe(false)
  })

  it("rings when the other left, lost the connection, or was last heard long ago", () => {
    const agora = Date.now()
    for (const foi of [
      (t: ToqueDaChamada) => t.ouvi(DM, BRUNO, SAI, agora),
      (t: ToqueDaChamada) => t.desligou(BRUNO),
    ]) {
      const toque = new ToqueDaChamada()
      toque.ouvi(DM, BRUNO, entra(agora, "dele"), agora)
      foi(toque)
      expect(envia(toque, entra(agora), agora)).toBe(true)
    }
    const toque = new ToqueDaChamada()
    toque.ouvi(DM, BRUNO, entra(agora - PRESENTE_NA_CHAMADA_MS, "dele"), agora)
    expect(envia(toque, entra(agora), agora)).toBe(true)
  })

  it('the question "who is in the call?" is not a goodbye', () => {
    const toque = new ToqueDaChamada()
    const agora = Date.now()
    toque.ouvi(DM, BRUNO, entra(agora, "dele"), agora)
    toque.ouvi(DM, BRUNO, { t: "voice.leave", at: agora, quemEsta: true } as Payload, agora)
    expect(envia(toque, entra(agora), agora)).toBe(false)
  })

  it("waits as long as the call does", () => {
    expect(PRESENTE_NA_CHAMADA_MS).toBe(PRESENCA_VALIDA_MS)
  })
})
