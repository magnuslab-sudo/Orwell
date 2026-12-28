import { ambitoDaChamada, type Payload, type UserAddress } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ALICE, anuncioDe, BRUNO, CANAL, CARLA, montarBrowser, pausa, ponte } from "../testes/chamada-falsa.js"
import { Call, type Participant } from "./call.js"

/**
 * Who is in the call: what each one announces, and since 1.4.20 what the server
 * says too. An account that receives and says nothing appears (J-5), and one that
 * went "invisible" does not disappear (D-11).
 */

const carencia = Call.CARENCIA_DO_ANUNCIO_MS

beforeEach(() => {
  montarBrowser()
  Call.CARENCIA_DO_ANUNCIO_MS = 30
})
afterEach(() => {
  Call.CARENCIA_DO_ANUNCIO_MS = carencia
})

async function emChamada() {
  const p = ponte(ALICE)
  const call = new Call(p)
  let ultima: Participant[] = []
  call.on("participants", ({ participants }) => (ultima = participants))
  await call.join(CANAL)
  const lista = (...addresses: UserAddress[]): Promise<void> =>
    call.handleSfuAviso({ t: "scope.roster", channel: CANAL, scope: ambitoDaChamada(CANAL, ""), addresses })
  return { p, call, lista, quem: () => ultima.map((cada) => `${cada.address}${cada.semAnuncio ? " (silent)" : ""}`) }
}

const SAIU = { t: "voice.leave", at: 1 } as Payload

describe("an account that listens and never announces itself (J-5)", () => {
  it("appears after the grace, with nothing else happening", async () => {
    const { call, lista, quem } = await emChamada()
    await lista(ALICE, BRUNO)
    expect(quem()).toEqual([])
    await vi.waitFor(() => expect(quem()).toEqual([`${BRUNO} (silent)`]))
    await lista(ALICE)
    expect(quem()).toEqual([])
    await call.leave()
  })

  it("is an ordinary person as soon as it announces, in either order", async () => {
    const { call, lista, quem } = await emChamada()
    await lista(ALICE, BRUNO, CARLA)
    await call.handleSignal(CANAL, CARLA, anuncioDe())
    await vi.waitFor(() => expect(quem()).toEqual([CARLA, `${BRUNO} (silent)`]))
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    expect(quem()).toEqual([CARLA, BRUNO])
    await call.leave()
  })

  it("comes back when somebody says goodbye and stays to listen", async () => {
    const { call, lista, quem } = await emChamada()
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    await lista(ALICE, BRUNO)
    await call.handleSignal(CANAL, BRUNO, SAIU)
    expect(quem()).toEqual([])
    await vi.waitFor(() => expect(quem()).toEqual([`${BRUNO} (silent)`]))
    await call.leave()
  })

  it("a list of another room, or after the call, changes nothing", async () => {
    const { call, quem } = await emChamada()
    await call.handleSfuAviso({ t: "scope.roster", channel: CANAL, scope: ambitoDaChamada(CANAL, "outra"), addresses: [BRUNO] })
    await pausa(50)
    expect(quem()).toEqual([])
    await call.leave()
    await call.handleSfuAviso({ t: "scope.roster", channel: CANAL, scope: ambitoDaChamada(CANAL, ""), addresses: [BRUNO] })
    await pausa(50)
    expect(quem()).toEqual([])
  })

  it("a server that does not say: only the announcements count, as before", async () => {
    const { call, quem } = await emChamada()
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    await pausa(50)
    expect(quem()).toEqual([BRUNO])
    await call.leave()
  })
})

describe('"invisible" in the middle of a call (D-11)', () => {
  it("the person stays while the server has them in the call, and leaves with it", async () => {
    const { call, lista, quem } = await emChamada()
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    await lista(ALICE, BRUNO)
    call.desligouSeDoServidor(BRUNO)
    expect(quem()).toEqual([BRUNO])
    await lista(ALICE)
    expect(quem()).toEqual([])
    await call.leave()
  })

  it("without that list, while we receive them", async () => {
    const { call, quem } = await emChamada()
    const scope = ambitoDaChamada(CANAL, "")
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    await call.handleSfuAviso({ t: "producer.new", channel: CANAL, scope, producer: "p1", address: BRUNO, fonte: "microfone" })
    call.desligouSeDoServidor(BRUNO)
    expect(quem()).toEqual([BRUNO])
    await call.handleSfuAviso({ t: "producer.closed", channel: CANAL, scope, producer: "p1" })
    expect(quem()).toEqual([])
    await call.leave()
  })

  it("and somebody who really went, with nothing left of them, goes at once", async () => {
    const { call, quem } = await emChamada()
    await call.handleSignal(CANAL, BRUNO, anuncioDe())
    call.desligouSeDoServidor(BRUNO)
    expect(quem()).toEqual([])
    await call.leave()
  })
})
