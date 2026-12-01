import { toBase64 } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * A-104 full (1.3.43): a Welcome that seats one device names it, and the server
 * keeps it per device. Here the computer seats a newly paired phone in its rooms:
 * every Welcome for the phone carries the phone's device key, which the server
 * checked against the account's devices. The pruning and the resync filter are in
 * `apps/server/src/store.test.ts`.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterAll(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

describe("Welcomes per device", () => {
  it("the seat of a new device in each room goes as a Welcome tagged with that device", async () => {
    const [dono] = await contasDeTeste(servidor, ["Dono"])
    abertas.push(dono!)
    const salas: string[] = []
    for (let i = 0; i < 3; i++) salas.push(await canalComTodos(servidor, dono!, []))
    const telemovel = await emparelharAparelho(dono!)
    abertas.push(telemovel)
    await ate(() => salas.every((sala) => telemovel.session.channels.includes(sala)), "o telemóvel nas salas", 60_000, 250)

    const aparelho = toBase64(telemovel.session.identity.deviceSigningPublicKey)
    const base = new DatabaseSync(servidor.baseDeDados, { readOnly: true })
    try {
      for (const sala of salas) {
        const linhas = base
          .prepare("SELECT device FROM events WHERE kind = 'welcome' AND recipient = ? AND channel = ?")
          .all(dono!.address, sala) as { device: string | null }[]
        expect(linhas.length).toBeGreaterThan(0)
        expect(linhas.map((l) => l.device)).toContain(aparelho)
      }
    } finally {
      base.close()
    }
  }, 120_000)
})
