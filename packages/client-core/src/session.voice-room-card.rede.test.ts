import { moradaDaVozPublica, type Payload } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import { ate, Cliente, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"
import { temGrupo } from "./grupos/armazemDeGrupos.js"

/**
 * A voice room of the public room can always be entered (hotfix of 28/12/2026).
 *
 * Production, 28/12/2026: four of the seven voice rooms had a group, no card and
 * nobody inside. Every join failed after its eight tries: Error 401.
 */

let server: ServidorDeTeste
let accounts: ContaDeTeste[] = []
let gateway: { VOICE_REFOUND_AFTER_MS: number }
let quietBefore = 0

beforeEach(async () => {
  server = await levantarServidor({ salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
  gateway = server.enclave.gateway.constructor as unknown as { VOICE_REFOUND_AFTER_MS: number }
  quietBefore = gateway.VOICE_REFOUND_AFTER_MS
}, 30_000)
afterEach(async () => {
  gateway.VOICE_REFOUND_AFTER_MS = quietBefore
  desligarContas(accounts)
  accounts = []
  await server.fechar()
})

const join = (room: string): Payload => ({ t: "voice.join", room, at: Date.now() }) as unknown as Payload
const leave = (room: string): Payload => ({ t: "voice.leave", room, at: Date.now() }) as unknown as Payload

async function voiceRoom(): Promise<{ room: string; group: string }> {
  accounts = await contasDeTeste(server, ["ana", "bruno", "carla"])
  await ate(() => accounts.every((account) => account.session.salaPublica.juntos), "all in the public room", 30_000)
  const room = `voice-${Date.now().toString(36)}`
  await accounts[0]!.session.upsertRoom(server.sala, { room, name: "Voice", kind: "voice", position: 100 })
  await ate(() => accounts.every((account) => account.session.roomsOf(server.sala).some((each) => each.room === room)), "all see the voice room")
  return { room, group: moradaDaVozPublica(server.sala, room) }
}

const together = (group: string, a: ContaDeTeste, b: ContaDeTeste): Promise<void> =>
  ate(async () => {
    if (!a.session.membersOf(group).includes(b.address) || !b.session.membersOf(group).includes(a.address)) return false
    const one = await a.session.mediaKey(server.sala, a.address)
    const two = await b.session.mediaKey(server.sala, a.address)
    return one !== null && two !== null && JSON.stringify(one) === JSON.stringify(two)
  }, "both in the group, with the same media key", 30_000)

describe("the card of a voice room", () => {
  it("is still there after someone took it and never entered", async () => {
    const { room, group } = await voiceRoom()
    const [ana, bruno, carla] = accounts as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.send(server.sala, join(room))
    const store = server.enclave.gateway.store
    await ate(() => store.hasGroupInfo(group), "Ana's card")
    await ana.session.send(server.sala, leave(room))

    const raw = await Cliente.ligarComCadeia(server.url, carla.session.identity)
    raw.enviar({ t: "channel.groupinfo.take", channel: group })
    expect((await raw.proximoDe("channel.groupinfo")).info).toBeTypeOf("string")
    raw.fechar()

    await bruno.session.send(server.sala, join(room))
    expect(temGrupo(bruno.vault.contents, group)).toBe(true)
    await carla.session.send(server.sala, join(room))
    await together(group, bruno, carla)
  }, 120_000)

  it("two people who join at the same moment both enter the same group", async () => {
    const { room, group } = await voiceRoom()
    const [ana, bruno, carla] = accounts as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.send(server.sala, join(room))
    await Promise.all([bruno.session.send(server.sala, join(room)), carla.session.send(server.sala, join(room))])
    await together(group, ana, bruno)
    await together(group, ana, carla)
    await together(group, bruno, carla)
  }, 120_000)

  it("a room with no card and nobody in it starts again, also for who was there before", async () => {
    const { room, group } = await voiceRoom()
    const [ana, bruno, carla] = accounts as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    const alerts: string[] = []
    for (const account of accounts) account.session.on("status", (status) => status.route === "toast" && alerts.push(String(status.code)))
    await ana.session.send(server.sala, join(room))
    await bruno.session.send(server.sala, join(room))
    await together(group, ana, bruno)
    await bruno.session.send(server.sala, leave(room))
    await ana.session.send(server.sala, leave(room))
    const store = server.enclave.gateway.store
    await ate(() => !store.isSubscribed(group, ana.address) && !store.isSubscribed(group, bruno.address), "nobody in the group")
    store.takeGroupInfo(group)
    const seqs = (): number[] => {
      const db = new DatabaseSync(server.baseDeDados, { readOnly: true })
      try {
        return (db.prepare("SELECT seq FROM events WHERE channel = ? ORDER BY seq").all(group) as { seq: number }[]).map((row) => row.seq)
      } finally {
        db.close()
      }
    }
    const seqBefore = seqs().at(-1)!

    gateway.VOICE_REFOUND_AFTER_MS = 0
    await bruno.session.send(server.sala, join(room))
    gateway.VOICE_REFOUND_AFTER_MS = quietBefore
    expect(temGrupo(bruno.vault.contents, group)).toBe(true)
    expect(seqs().every((seq) => seq > seqBefore)).toBe(true)
    await ana.session.send(server.sala, join(room))
    await together(group, bruno, ana)
    await carla.session.send(server.sala, join(room))
    await together(group, bruno, carla)
    expect(alerts).toEqual([])
  }, 120_000)

  it("a room with someone connected in it never starts again", async () => {
    const { room, group } = await voiceRoom()
    const [ana, bruno] = accounts as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ana.session.send(server.sala, join(room))
    const store = server.enclave.gateway.store
    await ate(() => store.hasGroupInfo(group), "Ana's card")
    store.takeGroupInfo(group)
    gateway.VOICE_REFOUND_AFTER_MS = 0
    await expect(bruno.session.send(server.sala, join(room))).rejects.toThrow()
    expect(store.claimantOf(group)).toBe(ana.address)
  }, 120_000)
})
