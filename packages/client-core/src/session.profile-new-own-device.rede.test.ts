import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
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
import { Session } from "./session.js"

/**
 * A new device of the account sends no whole profile where the profile is already
 * out (A-122), against a real server.
 *
 * The profile is per account: the members of each channel already have it. Before
 * this, the new device found no `publishedProfileAt` mark (it was not in the pairing
 * snapshot) and sent the whole profile to every channel it joined, and every other
 * device of the account forced it again when the new leaf grew the channel. On a
 * 100-channel account that was 8.6 MB per device.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const RETRATO = 30_000
const retrato = (): string => `data:image/png;base64,${Buffer.from(randomBytes(RETRATO)).toString("base64")}`

const ORCAMENTO = Session.PROFILE_BUDGET_PER_WINDOW

beforeEach(async () => {
  // The set-up sends many profiles in a minute; the budget is not what this measures, and a queue would blur it.
  Session.PROFILE_BUDGET_PER_WINDOW = 10_000
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  Session.PROFILE_BUDGET_PER_WINDOW = ORCAMENTO
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

/** Application events of the channel after `desde` that carry a whole profile (bigger than the portrait). */
function perfisInteiros(canal: string, desde: number): number {
  const base = new DatabaseSync(servidor.baseDeDados)
  try {
    const linhas = base
      .prepare("SELECT length(ciphertext) AS bytes FROM events WHERE channel = ? AND kind = 'application' AND seq > ?")
      .all(canal, desde) as { bytes: number }[]
    return linhas.filter(({ bytes }) => bytes > (RETRATO * 4) / 3).length
  } finally {
    base.close()
  }
}

function ultimoSeq(canal: string): number {
  const base = new DatabaseSync(servidor.baseDeDados)
  try {
    return (base.prepare("SELECT coalesce(max(seq), 0) AS seq FROM events WHERE channel = ?").get(canal) as { seq: number }).seq
  } finally {
    base.close()
  }
}

describe("a new device of the account (A-122)", () => {
  it("a new own device triggers no whole-profile resend", async () => {
    const [ana, bruno] = (await contasDeTeste(servidor, ["Ana", "Bruno"])) as [ContaDeTeste, ContaDeTeste]
    abertas.push(ana, bruno)
    await ana.session.updateProfile({ displayName: "Ana", donations: [], avatarDataUrl: retrato() })
    await ana.session.publicarPerfilPendente()
    const salas: string[] = []
    for (let i = 0; i < 3; i++) salas.push(await canalComTodos(servidor, ana, [bruno]))
    const versao = ana.session.profile.updatedAt
    await ate(() => salas.every((sala) => ana.vault.contents.publishedProfileAt[sala] === versao), "Ana's profile out in every room")
    // No reconnect before the measure: the repair round runs only at a connection, and none happens here.
    await new Promise((resolve) => setTimeout(resolve, 2_000))

    const marcas = new Map(salas.map((sala) => [sala, ultimoSeq(sala)]))
    const telemovel = await emparelharAparelho(ana)
    abertas.push(telemovel)
    await ate(() => salas.every((sala) => telemovel.session.channels.includes(sala)), "the phone in every room", 60_000)
    // The new leaf grows each room: give the triggers of both devices time to fire.
    await new Promise((resolve) => setTimeout(resolve, 5_000))

    const enviados = salas.map((sala) => perfisInteiros(sala, marcas.get(sala) ?? 0))
    console.log(`whole profiles after pairing, per room: ${enviados.join(", ")}`)
    expect(enviados).toEqual(salas.map(() => 0))
    // The phone knows the version is out in each room, and Bruno still has Ana's name.
    expect(salas.every((sala) => telemovel.vault.contents.publishedProfileAt[sala] === versao)).toBe(true)
    expect(bruno.vault.contents.directory[ana.address]?.payload["displayName"]).toBe("Ana")
  }, 180_000)
})
