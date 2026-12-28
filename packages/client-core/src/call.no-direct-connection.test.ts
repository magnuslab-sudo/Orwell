import type { Payload } from "@enclave/protocol"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ALICE, anuncioDe, BRUNO, CANAL, FakePeerConnection, fakeStream, montarBrowser, pausa, ponte, type Ponte } from "../testes/chamada-falsa.js"
import { Call } from "./call.js"

/**
 * A call through the server never opens a direct connection to another member
 * (J-1). A direct connection shows that member our IP address.
 *
 * Up to 1.4.19 the rule was "there is an engine", and there is none while the
 * microphone opens nor while the media is rebuilt: every signal that arrived in
 * those moments went to the peer-to-peer code.
 */

beforeEach(montarBrowser)

const DE_OUTRO: [string, Payload][] = [
  ["voice.join", anuncioDe()],
  ["voice.join alone", anuncioDe({ alone: true })],
  ["voice.join that asks for a repair", anuncioDe({ reparar: [ALICE], joinId: "other-life" })],
  ["voice.offer", { t: "voice.offer", to: ALICE, sdp: "v=0\r\n", at: 1 } as unknown as Payload],
  ["voice.answer", { t: "voice.answer", to: ALICE, sdp: "v=0\r\n", at: 1 } as unknown as Payload],
  ["voice.ice", { t: "voice.ice", to: ALICE, candidate: "{}", at: 1 } as unknown as Payload],
]

function chamada(p: Ponte = ponte(ALICE)) {
  const call = new Call(p)
  const diagnosticos: string[] = []
  const pessoas: string[][] = []
  call.on("diagnostic", ({ code }) => diagnosticos.push(code))
  call.on("error", () => {})
  call.on("participants", ({ participants }) => pessoas.push(participants.map((cada) => cada.address)))
  return { p, call, diagnosticos, pessoas }
}

/** No connection, and nothing sent that starts one. */
function semLigacaoDirecta(p: Ponte): void {
  expect(FakePeerConnection.instances).toHaveLength(0)
  expect(p.sent.filter((cada) => ["voice.offer", "voice.answer", "voice.ice"].includes(cada.t))).toEqual([])
}

describe("a call through the server", () => {
  for (const [nome, sinal] of DE_OUTRO) {
    it(`${nome}, while the microphone opens`, async () => {
      let abrir!: (fluxo: MediaStream) => void
      vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => new Promise((resolver) => (abrir = resolver)) } })
      const { p, call, pessoas } = chamada()
      const entrada = call.join(CANAL)
      await pausa()
      const tratado = call.handleSignal(CANAL, BRUNO, sinal)
      await pausa()
      abrir(fakeStream())
      await entrada
      await tratado
      await pausa()
      semLigacaoDirecta(p)
      // And whoever announced in that window is on the screen.
      if (sinal.t === "voice.join") expect(pessoas.at(-1)).toEqual([BRUNO])
      await call.leave()
    })

    it(`${nome}, while the engine enters`, async () => {
      const p = ponte(ALICE)
      let entrar!: () => void
      const original = p.sfu!.sfuEntrarNoAmbito
      p.sfu!.sfuEntrarNoAmbito = async (...argumentos) => {
        await new Promise<void>((resolver) => (entrar = resolver))
        return original(...argumentos)
      }
      const { call } = chamada(p)
      const entrada = call.join(CANAL)
      await pausa()
      await call.handleSignal(CANAL, BRUNO, sinal)
      entrar()
      await entrada
      await pausa()
      semLigacaoDirecta(p)
      await call.leave()
    })

    it(`${nome}, during a rebuild that fails and tries again`, async () => {
      const { p, call } = chamada()
      await call.join(CANAL)
      const original = p.sfu!.sfuEntrarNoAmbito
      p.sfu!.sfuEntrarNoAmbito = async () => {
        throw new Error("the media engine is down")
      }
      const refazer = call.ligacaoVoltou()
      await pausa()
      await call.handleSignal(CANAL, BRUNO, sinal)
      await call.rekey(CANAL)
      p.sfu!.sfuEntrarNoAmbito = original
      await call.ligacaoVoltou()
      await refazer
      await pausa()
      semLigacaoDirecta(p)
      await call.leave()
    })

    it(`${nome}, before the path of the call is known`, async () => {
      const p = ponte(ALICE)
      let responder!: (sim: boolean) => void
      p.sfu!.suportaSfu = () => new Promise((resolver) => (responder = resolver))
      const { call } = chamada(p)
      const entrada = call.join(CANAL)
      await pausa()
      await call.handleSignal(CANAL, BRUNO, sinal)
      responder(true)
      await entrada
      await pausa()
      semLigacaoDirecta(p)
      await call.leave()
    })
  }

  it("an engine that never comes up ends the call, and does not make it peer to peer", async () => {
    const p = ponte(ALICE)
    p.sfu!.sfuEntrarNoAmbito = async () => {
      throw new Error("this server has no media engine running")
    }
    const { call } = chamada(p)
    const entrada = call.join(CANAL)
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    await expect(entrada).rejects.toThrow("the call could not be set up on this server")
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    semLigacaoDirecta(p)
    expect(call.active).toBeFalsy()
  })

  it("the AFK room opens none either, also while the question is out", async () => {
    const p = ponte(ALICE)
    let responder!: (sim: boolean) => void
    p.salaAfk = () => new Promise((resolver) => (responder = resolver))
    const { call } = chamada(p)
    const entrada = call.join(CANAL, { room: "pausa" })
    await pausa()
    await call.handleSignal(CANAL, BRUNO, { ...anuncioDe(), room: "pausa" } as Payload)
    responder(true)
    await entrada
    await call.handleSignal(CANAL, BRUNO, { ...anuncioDe({ alone: true }), room: "pausa" } as Payload)
    await pausa()
    semLigacaoDirecta(p)
    await call.leave()
  })

  it("a call without a media server still connects directly: this file measures something", async () => {
    const p = ponte(ALICE)
    p.sfu!.suportaSfu = () => false
    const { call } = chamada(p)
    await call.join(CANAL)
    await call.handleSignal(CANAL, BRUNO, anuncioDe({ alone: true }))
    await pausa()
    expect(FakePeerConnection.instances.length).toBeGreaterThan(0)
    await call.leave()
  })
})
