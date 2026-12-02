import { parseServerName } from "@enclave/protocol"
import { mkdtempSync, rmSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { buildServer, type Enclave } from "../../../apps/server/src/app.js"
import type { ServerConfig } from "../../../apps/server/src/config.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, type ConfigDaSalaPublica } from "../../../apps/server/src/sala-publica.js"
import { ate, contasDeTeste, desligarContas, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The 1.4.1 hotfix of the public common room, end to end with real sessions.
 *
 * 1. The founder's migration of the MLS room's rooms and categories. On
 *    production (02/12/2026) it stored the roles and assignments and no room:
 *    the rate limit (30 sends a minute) ran out after them, every room was
 *    refused, the refusal was swallowed, and the migration never ran again
 *    because the state was no longer empty.
 * 2. The member list: the old MLS room's members are listed until the cutover,
 *    and a member who joins shows on every connected client at once.
 */

let contas: ContaDeTeste[] = []
let fechar: (() => Promise<void>) | undefined

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await fechar?.()
  fechar = undefined
})

/** One server on one database: first the MLS common room, then the public room with `sala`. */
async function servidorQueReinicia(): Promise<{
  servidor: ServidorDeTeste
  reiniciar: (sala: ConfigDaSalaPublica, antes?: (baseDeDados: string) => void) => Promise<void>
}> {
  const dir = mkdtempSync(join(tmpdir(), "enclave-migracao-"))
  const config: ServerConfig = {
    serverName: parseServerName("localhost"),
    bindHost: "127.0.0.1",
    bindPort: 0,
    dataDir: dir,
    databasePath: join(dir, "test.sqlite"),
    sfuPort: 0,
    sfuAnnouncedIp: "",
    retentionDays: 30,
    allowlist: [],
    turnUrls: [],
    turnSecret: "",
    turnTtl: 600,
    communityMode: false,
    commonRoom: "",
  }
  let enclave: Enclave = await buildServer(config)
  await enclave.app.listen({ host: "127.0.0.1", port: 0 })
  const porta = (enclave.app.server.address() as { port: number }).port
  const casa = parseServerName(`localhost:${porta}`)
  config.serverName = casa
  config.commonRoom = `!orwell:${casa}`
  const servidor: ServidorDeTeste = {
    enclave,
    url: `ws://127.0.0.1:${porta}/_enclave/gateway`,
    casa,
    sala: config.commonRoom,
    baseDeDados: config.databasePath,
    fechar: async () => {},
  }
  fechar = async () => {
    await enclave.close()
    rmSync(dir, { recursive: true, force: true })
  }
  return {
    servidor,
    reiniciar: async (sala, antes) => {
      await enclave.close()
      antes?.(config.databasePath)
      config.salaPublica = sala
      enclave = await buildServer(config)
      await enclave.app.listen({ host: "127.0.0.1", port: porta })
      servidor.enclave = enclave
    },
  }
}

/** The state keys the server holds for the room, by prefix. Read from the database file. */
function chavesNoServidor(baseDeDados: string, sala: string): { salas: number; categorias: number; cargos: number } {
  const db = new DatabaseSync(baseDeDados, { readOnly: true })
  try {
    const contar = (prefixo: string): number =>
      (db.prepare("SELECT COUNT(*) AS n FROM public_state WHERE canal = ? AND chave LIKE ?").get(sala, `${prefixo}%`) as { n: number }).n
    return { salas: contar("sala:"), categorias: contar("categoria:"), cargos: contar("cargo:") }
  } finally {
    db.close()
  }
}

/** The founder (Ana) organizes the MLS common room: two categories, four roles held by Bruno, three rooms. */
async function organizar(ana: ContaDeTeste, bruno: ContaDeTeste, sala: string): Promise<void> {
  await ana.session.upsertCategory(sala, { category: "Adega", position: 1 })
  await ana.session.upsertCategory(sala, { category: "Eira", position: 2 })
  for (let i = 0; i < 4; i++) await ana.session.defineRole(sala, { role: `cargo${i}`, name: `Cargo ${i}`, powers: ["fixar"] })
  await ana.session.assignRoles(sala, bruno.address, ["cargo0", "cargo1"])
  await ana.session.upsertRoom(sala, { room: "geral", name: "Geral", category: "Adega", kind: "text" })
  await ana.session.upsertRoom(sala, { room: "lagar", name: "Lagar", category: "Adega", kind: "text" })
  await ana.session.upsertRoom(sala, { room: "eira", name: "Eira", category: "Eira", kind: "text" })
}

const salasDe = (conta: ContaDeTeste, sala: string): string =>
  conta.session
    .roomsOf(sala)
    .map((entrada) => entrada.room)
    .sort()
    .join("|")

describe("public common room 1.4.1: the founder's migration", () => {
  it("moves every room and category even when the rate limit cuts it", async () => {
    const { servidor: s, reiniciar } = await servidorQueReinicia()
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "Bruno seated in the MLS group", 30_000)
    await organizar(ana, bruno, s.sala)
    const salas = ana.session.roomsOf(s.sala).length
    const categorias = ana.session.categoriesOf(s.sala).length
    expect(salasDe(ana, s.sala).split("|")).toEqual(expect.arrayContaining(["eira", "geral", "lagar"]))

    // Five sends per window: the roles alone use it up, as 30 a minute did on production.
    desligarContas(contas)
    await reiniciar({ ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 5, janelaDoRitmoMs: 1_500 })
    await ana.session.connect()
    await ate(() => ana.session.salaPublica.juntos, "Ana in the public room")
    await ate(() => chavesNoServidor(s.baseDeDados!, s.sala).salas === salas, "every room reaches the server", 60_000)
    await ate(() => chavesNoServidor(s.baseDeDados!, s.sala).categorias === categorias, "every category reaches the server", 30_000)
    expect(ana.avisos).not.toContain("public-room-migration-failed")

    // A newcomer who never was in the MLS room sees them.
    const [carla] = await contasDeTeste(s, ["carla"])
    contas.push(carla as ContaDeTeste)
    await ate(() => salasDe(carla as ContaDeTeste, s.sala) === salasDe(ana, s.sala), "Carla sees the founder's rooms", 30_000)
    expect((carla as ContaDeTeste).session.categoriesOf(s.sala).map((c) => c.category).sort()).toEqual(
      ana.session.categoriesOf(s.sala).map((c) => c.category).sort(),
    )
  }, 120_000)

  it("runs again when the server holds roles but no rooms", async () => {
    const { servidor: s, reiniciar } = await servidorQueReinicia()
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "Bruno seated in the MLS group", 30_000)
    await organizar(ana, bruno, s.sala)
    const salas = ana.session.roomsOf(s.sala).length
    const categorias = ana.session.categoriesOf(s.sala).length
    desligarContas(contas)
    const sala = { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000 }
    await reiniciar(sala)
    await ana.session.connect()
    await ate(() => chavesNoServidor(s.baseDeDados!, s.sala).salas === salas, "the first migration stores the rooms", 30_000)

    // Production's state: the roles and assignments there, the rooms and categories not.
    ana.session.disconnect()
    await reiniciar(sala, (baseDeDados) => {
      const db = new DatabaseSync(baseDeDados)
      db.prepare("DELETE FROM public_state WHERE canal = ? AND (chave LIKE 'sala:%' OR chave LIKE 'categoria:%')").run(s.sala)
      db.close()
    })
    expect(chavesNoServidor(s.baseDeDados!, s.sala)).toMatchObject({ salas: 0, categorias: 0 })
    expect(chavesNoServidor(s.baseDeDados!, s.sala).cargos).toBeGreaterThan(0)

    await ana.session.connect()
    await ate(() => chavesNoServidor(s.baseDeDados!, s.sala).salas === salas, "the founder's next join puts the rooms back", 30_000)
    await ate(() => chavesNoServidor(s.baseDeDados!, s.sala).categorias === categorias, "and the categories", 30_000)
    expect(ana.avisos).not.toContain("public-room-migration-failed")
  }, 120_000)
})

describe("public common room 1.4.1: the member list", () => {
  it("lists the old MLS room's members until the cutover, and a new member shows at once", async () => {
    const { servidor: s, reiniciar } = await servidorQueReinicia()
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "Bruno seated in the MLS group", 30_000)
    // A seated member subscribes on its next connect, as every 1.3.x client on production did.
    bruno.session.disconnect()
    await bruno.session.connect()
    await ate(() => s.enclave.store.localSubscribers(s.sala).includes(bruno.address), "Bruno subscribed to the old room", 15_000)
    desligarContas(contas)
    // The cutover minute is ahead: the old room is still open.
    await reiniciar({ ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000, corteDaSalaAntigaEm: Date.now() + 3_600_000 })

    // Only Ana is back: Bruno is still a member, through the old room.
    await ana.session.connect()
    await ate(() => ana.session.salaPublica.juntos, "Ana in the public room")
    await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "Bruno listed through the old room", 15_000)
    expect(ana.session.salaPublica.total).toBe(2)

    // A newcomer joins: Ana's list moves with no reload.
    const [carla] = await contasDeTeste(s, ["carla"])
    contas.push(carla as ContaDeTeste)
    await ate(() => ana.session.membersOf(s.sala).includes((carla as ContaDeTeste).address), "Carla shows on Ana's list live", 15_000)
    expect(ana.session.salaPublica.total).toBe(3)
  }, 120_000)
})
