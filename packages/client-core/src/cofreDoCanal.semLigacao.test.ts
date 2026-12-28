import { afterEach, describe, expect, it } from "vitest"
import { CofreDoCanal, type PortaDoCofre } from "./cofreDoCanal.js"

/**
 * A cofre request when the send itself fails (12/2026): the session refuses to send before
 * `auth.ok`, or while paused, and throws. The answer the cofre was already waiting for then
 * timed out with nobody listening: an unhandled rejection, which ends a Node process (the
 * mixed-versions run died on it when an updated device reconnected). The caller still gets the
 * send's own error; the dangling wait is handled.
 */

const CANAL = "!lagar:casa.pt"
const ouvidas: unknown[] = []
const ouvir = (razao: unknown): void => {
  ouvidas.push(razao)
}
afterEach(() => {
  process.off("unhandledRejection", ouvir)
  ouvidas.length = 0
})

function porta(): PortaDoCofre {
  return {
    vault: () => ({ unlocked: true, contents: { chavesDosCanais: { [CANAL]: { kid: "k", k: "x", desde: 0 } } } }) as never,
    sujar: () => {},
    ligado: () => true,
    servidorCapaz: () => true,
    enviar: () => {
      throw new Error("no connection to the server")
    },
    // The session's wait: it rejects on its own after its time, whoever listens.
    esperar: () => new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error("the server did not answer in time")), 5)),
    enviarPayload: async () => {},
    grupoDe: () => ({ state: { groupContext: { epoch: 1n } } }) as never,
    todasAsFolhasDisseram: () => true,
    canalDaConta: () => "!conta:casa.pt",
    salaComum: () => null,
    eDirecta: () => false,
    eMural: () => false,
    itens: async () => [],
    aplicar: async () => 0,
    eu: () => "@eu:casa.pt",
    registar: () => {},
    agendar: () => () => {},
  }
}

describe("o cofre do canal sem ligação", () => {
  it("um pedido cujo envio falha devolve o erro do envio, e a espera que fica não rebenta o processo", async () => {
    process.on("unhandledRejection", ouvir)
    const cofre = new CofreDoCanal(porta())
    await expect(cofre.ler(CANAL)).rejects.toThrow("no connection to the server")
    await new Promise((r) => setTimeout(r, 50))
    expect(ouvidas).toEqual([])
  })
})
