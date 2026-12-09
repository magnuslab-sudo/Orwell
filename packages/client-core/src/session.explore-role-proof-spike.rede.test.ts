import { toBase64, verificarAutoria } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  type ContaDeTeste,
  type ServidorDeTeste,
  levantarServidor,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Slice 0 spike (plan risk R1): an administrator can prove the role to the server with data
 * already on the device. The proof is the stored `role.assign` that made them admin: rebuilt
 * from the state book (`channelMemberRolesAt` keeps the author `por` and the `autoria`), it must
 * verify standalone with `verificarAutoria`, signed by a device of the founder.
 *
 * Proved on three holders: the admin, a member who saw the assignment live, and a member
 * seated AFTER it (who learned it from the Welcome portrait only).
 */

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

function provaGuardada(conta: ContaDeTeste, canal: string, sujeito: string): { por: string; payload: Record<string, unknown> } | null {
  const contents = conta.vault.contents
  const carimbo = contents.channelMemberRolesAt?.[canal]?.[sujeito]
  const roles = contents.channelMemberRoles[canal]?.[sujeito]
  if (!carimbo?.por || carimbo.autoria === undefined || !roles) return null
  return { por: carimbo.por, payload: { t: "role.assign", subject: sujeito, roles: [...roles], assignedAt: carimbo.at, autoria: carimbo.autoria } }
}

describe("spike R1: the stored role.assign proves the admin role standalone", { timeout: 180_000 }, () => {
  it("verifies on the admin, on a live witness and on a member seated after the assignment", async () => {
    const [ana, bruno, carla, dora] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla", "Dora"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!, dora!)
    const canal = await canalComTodos(servidor, ana!, [bruno!, carla!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    for (const conta of [bruno!, carla!]) {
      await ate(() => (conta.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), `${conta.nome} sees Bruno as admin`, 30_000)
    }
    await ana!.session.seat(canal, dora!.address)
    await ate(() => (dora!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Dora sees Bruno as admin", 30_000)

    const anaDevice = toBase64(ana!.session.identity.deviceSigningPublicKey)
    for (const conta of [bruno!, carla!, dora!]) {
      const prova = provaGuardada(conta, canal, bruno!.address)
      expect(prova, `${conta.nome} keeps the author and the autoria`).not.toBeNull()
      expect(prova!.por).toBe(ana!.address)
      const veredicto = verificarAutoria(canal, prova!.por, prova!.payload)
      expect(veredicto, `${conta.nome}'s rebuilt role.assign verifies`).toEqual({ ok: true, aparelho: anaDevice })
      // Bound to the channel: the same proof does not verify for another one.
      expect(verificarAutoria(`${canal}x`, prova!.por, prova!.payload).ok).toBe(false)
    }
  })
})
