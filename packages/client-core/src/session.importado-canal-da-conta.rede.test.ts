import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  CofreEmMemoria,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { ArmazemEmMemoria, Session, Vault } from "@enclave/client-core"

/**
 * A device imported from the account file joins the account's own channel
 * (production bug since 1.3.26, found in the 1.4.0 device pass).
 *
 * An imported device has no seat in any channel yet, so it never announced
 * itself to its siblings, and the signal that makes a sibling invite it travels
 * only inside a channel both share. An account with no other channel never let
 * it into the account channel, and nothing it wrote in the account state (its
 * name, read marks) ever reached the other devices. Now a device with the
 * account key notes a device new in its own manifest as able to join, and the
 * invite is retried every 10 s while the new device has no key packages yet
 * (instead of a 10-minute brake).
 *
 * The computer learns of the import at its next connection, from its own
 * manifest. A lone device had never recorded the devices it knew
 * (`aparelhosConhecidos`), so that first read announced nobody and let nobody in.
 *
 * Red before the fix (90 s, the imported device never entered the account
 * channel); green after, in about 7 s.
 */

const FRASE = "frase-passe-de-teste"
let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  desligarContas(abertas.splice(0))
})

afterAll(async () => {
  await servidor?.fechar()
})

async function importar(ficheiro: Uint8Array): Promise<ContaDeTeste> {
  const backend = new CofreEmMemoria()
  const vault = new Vault(backend)
  const armazem = new ArmazemEmMemoria()
  const session = new Session(vault, { armazem })
  const avisos: string[] = []
  session.on("status", (evento) => {
    if (evento.code) avisos.push(evento.code)
  })
  await vault.importVault(ficheiro, FRASE, { passagem: (pedido) => session.passagemDoImportar(pedido) })
  await vault.unlock(FRASE)
  const identidade = session.loadIdentity()
  await session.connect()
  return { nome: "Ana importada", session, vault, backend, armazem, address: identidade.address, avisos }
}

describe("a device imported from the account file, in an account with no other channel", () => {
  it("joins the account channel, and what it writes in the account state reaches the computer", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const canalDaConta = ana!.session.canalDaConta
    // No other channel: nothing else the two devices could share. (A lone device founds the
    // account channel only when a sibling exists.)
    expect(ana!.session.channels.filter((canal) => canal !== canalDaConta)).toEqual([])

    await ana!.session.flush()
    const novo = await importar(await ana!.vault.exportVault())
    abertas.push(novo)
    // The computer learns of the new device at its next connection (it shares no channel with
    // it yet, so no live signal can reach it): it reads its own manifest at login.
    ana!.session.disconnect()
    await ana!.session.connect()

    await ate(() => novo.session.groupFor(canalDaConta) !== undefined, "the imported device enters the account channel", 90_000, 250)
    await novo.session.updateProfile({ displayName: "Ana nova", donations: [] })
    await ate(() => ana!.vault.contents.profile.displayName === "Ana nova", "the computer adopts the name written on the imported device", 60_000, 250)
  }, 240_000)
})
