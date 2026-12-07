import { moradaDeSala, parseServerName } from "@enclave/protocol"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { buildServer, type Enclave } from "../../../apps/server/src/app.js"
import type { ServerConfig } from "../../../apps/server/src/config.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { temGrupo } from "./grupos/armazemDeGrupos.js"

/**
 * The public common room, end to end with real sessions (1.4.0, decision D1).
 *
 * Real accounts, each with its own `Session` and vault, against a real server
 * with the room on. What the person sees is the same channel as before: it is
 * in `channels`, a message goes out with `send`, arrives as `message`, lands in
 * `history`, comes back after a reconnect and pages back with `backfillBefore`.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

async function subir(): Promise<ServidorDeTeste> {
  servidor = await levantarServidor({
    salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000, leiturasPorMinuto: 10_000 },
  })
  return servidor
}

const corpos = (conta: ContaDeTeste, sala: string): string[] =>
  conta.session
    .history(sala)
    .map((entrada) => (entrada.payload.t === "message" ? entrada.payload.body : null))
    .filter((corpo): corpo is string => corpo !== null)

let ids = 0
function mensagem(texto: string) {
  return { t: "message" as const, id: `sp-${++ids}-${Date.now()}`, sentAt: Date.now(), body: texto, attachments: [], links: [], mentions: [] }
}

describe("public common room: sessions", () => {
  it("joins without MLS, sends, delivers, keeps history, catches up after a reconnect, pages back", async () => {
    const s = await subir()
    contas = await contasDeTeste(s, ["ana", "bruno"])
    const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos && bruno.session.salaPublica.juntos, "both joined the public room")
    expect(ana.session.channels).toContain(s.sala)
    expect(bruno.session.channels).toContain(s.sala)
    // No MLS group for the common room on either side, and the server stored no MLS event for it.
    expect(s.enclave.store.hasGroupInfo(s.sala)).toBe(false)
    // The first to join founded it.
    expect(ana.session.salaPublica.fundador ?? bruno.session.salaPublica.fundador).toBeDefined()

    const recebidas: string[] = []
    bruno.session.on("message", (evento) => {
      if (evento.channel === s.sala && evento.payload.t === "message") recebidas.push(evento.payload.body)
    })
    await ana.session.send(s.sala, mensagem("olá da Ana"))
    await ate(() => recebidas.includes("olá da Ana"), "Bruno gets Ana's message live")
    await ate(() => corpos(bruno, s.sala).includes("olá da Ana"), "it is in Bruno's history")
    expect(corpos(ana, s.sala)).toContain("olá da Ana")
    // The stored entry carries the server's seq, on both sides.
    const daAna = ana.session.history(s.sala).find((entrada) => entrada.payload.t === "message" && entrada.payload.body === "olá da Ana")
    expect(daAna?.seq).toBeGreaterThan(0)

    // Bruno goes away; Ana writes; Bruno comes back and catches up from his anchor.
    bruno.session.disconnect()
    for (let i = 0; i < 5; i++) await ana.session.send(s.sala, mensagem(`ausente ${i}`))
    await bruno.session.connect()
    await ate(() => [0, 1, 2, 3, 4].every((i) => corpos(bruno, s.sala).includes(`ausente ${i}`)), "Bruno catches up after the reconnect")
    const ordem = corpos(bruno, s.sala).filter((corpo) => corpo.startsWith("ausente"))
    expect(ordem).toEqual(["ausente 0", "ausente 1", "ausente 2", "ausente 3", "ausente 4"])
    expect(bruno.session.salaPublica.invalidos).toBe(0)
  }, 60_000)

  it("a newcomer gets the newest page, then older pages on demand", async () => {
    const s = await subir()
    contas = await contasDeTeste(s, ["ana"])
    const [ana] = contas as [ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    for (let i = 0; i < 260; i++) await ana.session.send(s.sala, mensagem(`antiga ${i}`))
    const [carla] = await contasDeTeste(s, ["carla"])
    contas.push(carla as ContaDeTeste)
    const c = carla as ContaDeTeste
    await ate(() => c.session.salaPublica.juntos, "Carla joined")
    await ate(() => corpos(c, s.sala).includes("antiga 259"), "the newest page")
    expect(corpos(c, s.sala)).not.toContain("antiga 0")
    let paginas = 0
    while (!corpos(c, s.sala).includes("antiga 0") && paginas < 10) {
      await c.session.backfillBefore(s.sala)
      paginas += 1
    }
    expect(corpos(c, s.sala)).toContain("antiga 0")
    const todas = corpos(c, s.sala).filter((corpo) => corpo.startsWith("antiga"))
    expect(new Set(todas).size).toBe(260)
  }, 120_000)

  it("a newcomer's Load older pages back on the room's log until the start (1.4.7, U2)", async () => {
    const s = await subir()
    contas = await contasDeTeste(s, ["ana"])
    const [ana] = contas as [ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    for (let i = 0; i < 260; i++) await ana.session.send(s.sala, mensagem(`antiga ${i}`))
    const [carla] = await contasDeTeste(s, ["carla"])
    contas.push(carla as ContaDeTeste)
    const c = carla as ContaDeTeste
    await ate(() => c.session.salaPublica.juntos, "Carla joined")
    await ate(() => corpos(c, s.sala).includes("antiga 259"), "the newest page")
    expect(corpos(c, s.sala)).not.toContain("antiga 0")
    // No other member is online: the past comes from the room's log on the server, not from a member.
    ana.session.disconnect()
    // The interface's two calls: the button shows, and a tap brings the rest.
    expect(c.session.hasOlderFromMembers(s.sala)).toBe(true)
    const resultados: string[] = []
    for (let toque = 0; toque < 5 && c.session.hasOlderFromMembers(s.sala); toque++) {
      resultados.push((await c.session.loadOlderFromMembers(s.sala)).outcome)
    }
    expect(resultados).toEqual(["loaded"])
    expect(c.session.hasOlderFromMembers(s.sala)).toBe(false)
    expect(corpos(c, s.sala)).toContain("antiga 0")
    expect(new Set(corpos(c, s.sala).filter((corpo) => corpo.startsWith("antiga"))).size).toBe(260)
    // One more tap: the start.
    expect((await c.session.loadOlderFromMembers(s.sala)).outcome).toBe("end")
  }, 120_000)

  it("the founder bans: every session of that account is told, and the ban holds after a reconnect", async () => {
    const s = await subir()
    contas = await contasDeTeste(s, ["ana"])
    const [ana] = contas as [ContaDeTeste]
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    const [bruno] = await contasDeTeste(s, ["bruno"])
    contas.push(bruno as ContaDeTeste)
    const b = bruno as ContaDeTeste
    await ate(() => b.session.salaPublica.juntos, "Bruno joined")
    expect(ana.session.salaPublica.fundador).toBe(ana.address)
    // No invite and no expel there, for the founder too: the room has no MLS group, everyone
    // joins it at sign-up, and an invite failed with "not a member of this channel" (03/12/2026).
    expect(ana.session.may(s.sala, "convidar")).toBe(false)
    expect(ana.session.may(s.sala, "expulsar")).toBe(false)
    // Only there: in a community of her own the founder still invites, and the invite is made.
    const adega = moradaDeSala(s.casa)
    await ana.session.createSpaceChannel(adega, "Adega")
    await ate(() => ana.session.founderOf(adega) === ana.address, "Ana founds a community")
    expect(ana.session.may(adega, "convidar")).toBe(true)
    const convite = await ana.session.criarConvite(adega)
    expect(convite.longa.length).toBeGreaterThan(0)
    // Bruno is not the founder: his ban attempt is refused by the server.
    await expect(b.session.banFromCommonRoom(ana.address)).rejects.toThrow("refused")
    await ana.session.banFromCommonRoom(b.address)
    await ate(() => b.avisos.includes("public-room-banned"), "Bruno is told")
    // The Bans tab of the Orwell channel: the founder sees it, and so does a device that reads the state later.
    expect(ana.session.mayManageBans(s.sala)).toBe(true)
    expect(b.session.mayManageBans(s.sala)).toBe(false)
    expect(ana.session.bansOf(s.sala).map((ban) => [ban.address, ban.by])).toEqual([[b.address, ana.address]])
    const [tardia] = await contasDeTeste(s, ["tardia"])
    contas.push(tardia as ContaDeTeste)
    await ate(() => (tardia as ContaDeTeste).session.bansOf(s.sala).some((ban) => ban.address === b.address), "a later member reads the ban from the state")
    expect(b.session.salaPublica.juntos).toBe(false)
    await expect(b.session.send(s.sala, mensagem("ainda cá?"))).rejects.toThrow()
    // A reconnect does not get him back in.
    b.session.disconnect()
    b.avisos.length = 0
    await b.session.connect()
    await ate(() => b.session.salaPublica.canal !== null, "Bruno reconnected")
    await expect(b.session.send(s.sala, mensagem("e agora?"))).rejects.toThrow()
    // Told once, not at every connection.
    expect(b.avisos.filter((code) => code === "public-room-banned")).toHaveLength(0)
    expect(b.session.salaPublica.juntos).toBe(false)
    // Lifted, he is back.
    await ana.session.banFromCommonRoom(b.address, false)
    expect(ana.session.bansOf(s.sala)).toEqual([])
    await b.session.ensureCommonRoom()
    await ate(() => b.session.salaPublica.juntos, "Bruno joins after the ban is lifted")
  }, 60_000)
})

/**
 * One server, restarted on the same database and port: first with the MLS
 * common room, then with the public room on. The cutover as the runbook does it.
 */
async function servidorQueReinicia(): Promise<{ servidor: ServidorDeTeste; reiniciar: (comSala: boolean) => Promise<void>; fechar: () => Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "enclave-corte-"))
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
  return {
    servidor,
    reiniciar: async (comSala) => {
      await enclave.close()
      config.salaPublica = comSala ? { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000 } : undefined
      enclave = await buildServer(config)
      await enclave.app.listen({ host: "127.0.0.1", port: porta })
      servidor.enclave = enclave
    },
    fechar: async () => {
      await enclave.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

describe("public common room: the cutover", () => {
  it("an MLS member moves to the public room: the group goes, the history before the cut stays, the numbering goes on", async () => {
    const reinicio = await servidorQueReinicia()
    const s = reinicio.servidor
    try {
      contas = await contasDeTeste(s, ["ana", "bruno"])
      const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
      await ate(() => ana.session.channels.includes(s.sala) && bruno.session.channels.includes(s.sala), "both in the MLS common room")
      await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "Bruno seated in the MLS group", 30_000)
      await ana.session.send(s.sala, mensagem("antes do corte"))
      await ate(() => corpos(bruno, s.sala).includes("antes do corte"), "Bruno reads it through MLS", 30_000)
      expect(temGrupo(ana.vault.contents, s.sala)).toBe(true)
      const seqAntes = ana.session.history(s.sala).find((e) => e.payload.t === "message" && e.payload.body === "antes do corte")?.seq ?? -1

      // The cutover: the same server, the same database, now with the public room.
      desligarContas(contas)
      await reinicio.reiniciar(true)
      await ana.session.connect()
      await bruno.session.connect()
      await ate(() => ana.session.salaPublica.juntos && bruno.session.salaPublica.juntos, "both in the public room")
      // The MLS group is gone from the vault; the channel and its history are not.
      expect(temGrupo(ana.vault.contents, s.sala)).toBe(false)
      expect(ana.session.channels).toContain(s.sala)
      expect(ana.session.archivedChannels().map((c) => c.channel)).not.toContain(s.sala)
      expect(corpos(ana, s.sala)).toContain("antes do corte")
      expect(corpos(bruno, s.sala)).toContain("antes do corte")
      // The founder of the MLS room is the founder of the public room.
      expect(ana.session.salaPublica.fundador).toBe(ana.address)

      await bruno.session.send(s.sala, mensagem("depois do corte"))
      await ate(() => corpos(ana, s.sala).includes("depois do corte"), "Ana reads it in the public room")
      const historia = corpos(ana, s.sala)
      expect(historia.indexOf("antes do corte")).toBeLessThan(historia.indexOf("depois do corte"))
      const seqDepois = ana.session.history(s.sala).find((e) => e.payload.t === "message" && e.payload.body === "depois do corte")?.seq ?? -1
      expect(seqDepois).toBeGreaterThan(seqAntes)

      // The migration: the founder republished the rooms it held from MLS, signed, and a
      // newcomer who never was in the MLS room sees the same rooms.
      const salasDaAna = ana.session.roomsOf(s.sala).map((sala) => sala.room).sort()
      expect(salasDaAna.length).toBeGreaterThan(0)
      const [carla] = await contasDeTeste(s, ["carla"])
      contas.push(carla as ContaDeTeste)
      const c = carla as ContaDeTeste
      await ate(() => c.session.salaPublica.juntos, "Carla joined the public room")
      await ate(() => c.session.roomsOf(s.sala).map((sala) => sala.room).sort().join("|") === salasDaAna.join("|"), "Carla sees the founder's rooms")
      expect(c.session.founderOf(s.sala) ?? c.session.salaPublica.fundador).toBe(ana.address)
    } finally {
      desligarContas(contas)
      contas = []
      await reinicio.fechar()
    }
  }, 120_000)

  it("the runbook's undo: the room turned off after the migration; 1.4.0 devices go back to the MLS room by its card and talk", async () => {
    const reinicio = await servidorQueReinicia()
    const s = reinicio.servidor
    try {
      contas = await contasDeTeste(s, ["ana", "bruno"])
      const [ana, bruno] = contas as [ContaDeTeste, ContaDeTeste]
      await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "both in the MLS group", 30_000)
      await ana.session.send(s.sala, mensagem("mls antes"))
      await ate(() => corpos(bruno, s.sala).includes("mls antes"), "Bruno reads it through MLS", 30_000)

      // The day: the public room on, the migration runs, people talk there.
      desligarContas(contas)
      await reinicio.reiniciar(true)
      await ana.session.connect()
      await bruno.session.connect()
      await ate(() => ana.session.salaPublica.juntos && bruno.session.salaPublica.juntos, "both in the public room")
      await ana.session.send(s.sala, mensagem("na publica"))
      await ate(() => corpos(bruno, s.sala).includes("na publica"), "Bruno reads it in the public room")
      expect(temGrupo(ana.vault.contents, s.sala)).toBe(false)

      // Undo: the room off again. The devices see no capability and go back to MLS.
      desligarContas(contas)
      await reinicio.reiniciar(false)
      await ana.session.connect()
      await bruno.session.connect()
      await ate(() => temGrupo(ana.vault.contents, s.sala) && temGrupo(bruno.vault.contents, s.sala), "both back in the MLS group", 60_000)
      await ate(() => ana.session.membersOf(s.sala).includes(bruno.address), "seated together", 60_000)
      await bruno.session.send(s.sala, mensagem("mls depois"))
      await ate(() => corpos(ana, s.sala).includes("mls depois"), "Ana reads Bruno through MLS again", 60_000)
      // Nothing of the three periods is lost on the device.
      expect(corpos(ana, s.sala)).toEqual(expect.arrayContaining(["mls antes", "na publica", "mls depois"]))
    } finally {
      desligarContas(contas)
      contas = []
      await reinicio.fechar()
    }
  }, 180_000)
})
