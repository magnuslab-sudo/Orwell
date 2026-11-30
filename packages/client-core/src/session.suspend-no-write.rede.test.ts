import { Session, Vault } from "@enclave/client-core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A suspend with only `lastOnlineAt` changed does not write the vault (A-045).
 *
 * iOS fires `pagehide` with `persisted` on every screen lock and app switch, and
 * the web host then calls `disconnect()` with every write forced onto the page
 * thread. `disconnect()` marked the vault dirty for `lastOnlineAt` alone, so an
 * idle account paid one whole-vault seal on every glance at the phone. The value
 * is read in calendar days ("You haven't logged in X days"): the disconnect now
 * writes it only when the copy on disk is older than `MARCA_ONLINE_VALIDA_MS`.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const sessoes: Session[] = []
const validaAntes = Session.MARCA_ONLINE_VALIDA_MS
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterAll(async () => {
  Session.MARCA_ONLINE_VALIDA_MS = validaAntes
  desligarContas(abertas.splice(0))
  for (const sessao of sessoes.splice(0)) sessao.disconnect()
  await servidor?.fechar()
})

/** Waits until no vault write happened for `quietoMs`. */
async function assentar(conta: Pick<ContaDeTeste, "backend">, quietoMs = 1_500): Promise<void> {
  let ultima = conta.backend.escritas
  let paradoDesde = Date.now()
  await ate(() => {
    if (conta.backend.escritas !== ultima) {
      ultima = conta.backend.escritas
      paradoDesde = Date.now()
    }
    return Date.now() - paradoDesde >= quietoMs
  }, "the vault settles", 60_000)
}

describe("suspend without a vault write", { timeout: 120_000 }, () => {
  it("a suspend with only lastOnlineAt changed does not write the vault", async () => {
    const [conta] = await contasDeTeste(servidor, ["Ana"])
    abertas.push(conta!)
    await conta!.session.flush()
    await assentar(conta!)
    const antes = conta!.backend.escritas

    conta!.session.disconnect()
    await conta!.session.flush()
    await assentar(conta!, 500)

    expect(conta!.backend.escritas).toBe(antes)
  })

  it("the disconnect still writes lastOnlineAt when the copy on disk is old", async () => {
    const [conta] = await contasDeTeste(servidor, ["Bruno"])
    abertas.push(conta!)
    await conta!.session.flush()
    await assentar(conta!)
    const antes = conta!.backend.escritas
    Session.MARCA_ONLINE_VALIDA_MS = 0
    try {
      const desligouEm = Date.now()
      conta!.session.disconnect()
      await conta!.session.flush()
      await assentar(conta!, 500)
      expect(conta!.backend.escritas).toBe(antes + 1)
      const noDisco = new Vault(conta!.backend)
      await noDisco.unlock("frase-passe-de-teste")
      expect(noDisco.contents.lastOnlineAt).toBeGreaterThanOrEqual(desligouEm)
    } finally {
      Session.MARCA_ONLINE_VALIDA_MS = validaAntes
    }
  })
})
