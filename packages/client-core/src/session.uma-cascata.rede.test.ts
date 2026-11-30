import type { Payload } from "@enclave/protocol"
import { Session } from "@enclave/client-core"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * One join into the common room, one cascade (25/11/2026).
 *
 * Measured in production, `!984`, 24 h: in the minute of a join commit, 370 to
 * 706 small events, where one cascade is ~175 frames. Two to four admin devices
 * said the whole cascade for the same join. The turn order (`ARRUMACAO_POR_VEZ_MS`)
 * went by account, so every device of the first admin spoke at once, and a
 * device never counted the frames of its own account's other device as heard.
 * And a turn of 1.2 s is shorter than a real first frame: a send waits for the
 * group's turn and a whole vault write, so the next admin often heard nothing yet
 * and spoke too.
 *
 * Each test counts what every admin device SENT (frames by kind), because a
 * receiver drops a repeat before the interface sees it (hotfix 1.3.12).
 */

const TIPOS_DE_ESTADO = new Set(["room.created", "role.define", "role.assign", "channel.meta", "channel.category", "space.meta"])

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
const vigiaOriginal = Session.ARRUMACAO_VIGIA_MS
/** The listening window before a cascade (0 before it existed, to run this file on the old code). */
const ESCUTA = (Session as unknown as { ARRUMACAO_ESCUTA_MS?: number }).ARRUMACAO_ESCUTA_MS ?? 0

beforeEach(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(async () => {
  Session.ARRUMACAO_VIGIA_MS = vigiaOriginal
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

const esperar = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

interface Vigia {
  /** State frames sent to the channel, by kind. */
  porTipo: Map<string, number>
  /** Before the next state send: what to do (delay, cut). */
  antes?: (payload: Payload | readonly Payload[]) => Promise<void>
}

/** Counts the state frames this device sends to this channel. */
function vigiar(conta: ContaDeTeste, canal: string): Vigia {
  const vigia: Vigia = { porTipo: new Map() }
  const contar = (payload: Payload): void => {
    if (TIPOS_DE_ESTADO.has(payload.t)) vigia.porTipo.set(payload.t, (vigia.porTipo.get(payload.t) ?? 0) + 1)
  }
  const original = conta.session.send.bind(conta.session)
  conta.session.send = async (channel: string, payload: Payload, opcoes?: { daPessoa?: boolean }): Promise<void> => {
    if (channel === canal && TIPOS_DE_ESTADO.has(payload.t)) {
      await vigia.antes?.(payload)
      contar(payload)
    }
    return original(channel, payload, opcoes)
  }
  const emLote = conta.session.sendBatch.bind(conta.session)
  conta.session.sendBatch = async (channel: string, payloads: readonly Payload[]): Promise<void> => {
    if (channel === canal && payloads.some((payload) => TIPOS_DE_ESTADO.has(payload.t))) {
      await vigia.antes?.(payloads)
      for (const payload of payloads) contar(payload)
    }
    return emLote(channel, payloads)
  }
  return vigia
}

const soma = (vigias: Vigia[], tipo: string): number => vigias.reduce((total, vigia) => total + (vigia.porTipo.get(tipo) ?? 0), 0)

/**
 * The common room run by Ana (founder) with Bruno and Carla as admins, a role,
 * a category, three rooms and many assignments, as in `!984`. With `telemovel`,
 * Ana also has a second device online.
 */
async function salaComTresAdministradores(telemovel: boolean): Promise<{
  ana: ContaDeTeste
  bruno: ContaDeTeste
  carla: ContaDeTeste
  aparelhos: ContaDeTeste[]
  comum: string
}> {
  const [ana, bruno, carla] = (await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"])) as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  abertas.push(ana, bruno, carla)
  const comum = servidor.sala
  await ana.session.ensureCommonRoom()
  await ate(() => ana.session.channels.includes(comum), "a Ana está na sala comum", 30_000)
  if (!ana.session.founderOf(comum)) await ana.session.claimFounder(comum)
  await ate(() => ana.session.founderOf(comum) === ana.address, "a Ana funda a sala comum")
  await ana.session.updateSpaceMeta(comum, { name: "Praça", topic: "a sala de todos" })
  await ana.session.defineRole(comum, { role: "guarda", name: "Guarda", powers: ["convidar"] })
  await ana.session.upsertCategory(comum, { category: "Adega", position: 1 })
  for (let i = 0; i < 3; i++) await ana.session.upsertRoom(comum, { room: `sala-${i}`, name: `sala ${i}`, category: "Adega" })
  const atribuicoes: Payload[] = []
  for (let i = 0; i < 30; i++) {
    atribuicoes.push({ t: "role.assign", subject: `@sem-conta-${i}:${servidor.casa}`, roles: ["guarda"], assignedAt: Date.now() + i })
  }
  await ana.session.sendBatch(comum, atribuicoes)
  for (const admin of [bruno, carla]) {
    await admin.session.ensureCommonRoom()
    await ate(() => admin.session.channels.includes(comum), `${admin.nome} entra`, 30_000)
    await ana.session.assignRoles(comum, admin.address, ["admin"])
    await ate(() => admin.session.mayEditChannel(comum), `${admin.nome} manda`, 30_000)
  }
  const aparelhos = [ana, bruno, carla]
  if (telemovel) {
    const telefone = await emparelharAparelho(ana)
    abertas.push(telefone)
    await telefone.session.ensureCommonRoom()
    await ate(() => telefone.session.channels.includes(comum), "o telemóvel da Ana está na sala comum", 60_000)
    await ate(() => telefone.session.mayEditChannel(comum), "o telemóvel da Ana manda", 30_000)
    aparelhos.push(telefone)
  }
  await ate(() => servidor.enclave.store.hasGroupInfo(comum), "o cartão está no servidor", 30_000)
  // Past every turn of the joins above.
  await esperar(Session.ARRUMACAO_POR_VEZ_MS * Session.ARRUMACAO_VEZES + ESCUTA + 3_000)
  return { ana, bruno, carla, aparelhos, comum }
}

/** Eva joins by the card and holds the whole state. */
async function evaEntraEFicaComTudo(ana: ContaDeTeste, comum: string, prazoMs = 30_000): Promise<ContaDeTeste> {
  const [eva] = (await contasDeTeste(servidor, ["Eva"])) as [ContaDeTeste]
  abertas.push(eva)
  await eva.session.ensureCommonRoom()
  await ate(() => eva.session.channels.includes(comum), "a Eva entra pelo cartão", 30_000)
  await ate(() => eva.session.founderOf(comum) === ana.address, "a Eva sabe quem fundou", prazoMs)
  await ate(() => eva.session.spaceMeta(comum)?.name === "Praça", "a Eva vê o nome", prazoMs)
  await ate(() => eva.session.roomsOf(comum).length === ana.session.roomsOf(comum).length, "a Eva vê as salas", prazoMs)
  await ate(() => eva.session.rolesOf(comum).some((papel) => papel.role === "guarda"), "a Eva conhece o cargo", prazoMs)
  const comPapel = Object.keys(ana.session.vault.contents.channelMemberRoles[comum] ?? {}).length
  await ate(
    () => Object.keys(eva.session.vault.contents.channelMemberRoles[comum] ?? {}).length >= comPapel,
    "a Eva sabe quem tem cargo",
    prazoMs,
  )
  return eva
}

/** How many `role.assign` one cascade carries: one per address with a role. */
function atribuicoesDeUmaCascata(ana: ContaDeTeste, comum: string): number {
  return new Set([
    ...Object.keys(ana.session.vault.contents.channelMemberRoles[comum] ?? {}),
    ...(ana.session.vault.contents.channelAdmins[comum] ?? []),
  ]).size
}

describe("uma entrada na sala comum, uma cascata", () => {
  it("três administradores ligados, um deles com dois aparelhos: só um aparelho diz a cascata", async () => {
    const { ana, aparelhos, comum } = await salaComTresAdministradores(true)
    const vigias = aparelhos.map((aparelho) => vigiar(aparelho, comum))
    const antes = aparelhos.map((aparelho) => aparelho.session.estatisticasDaArrumacao.cascatas)

    await evaEntraEFicaComTudo(ana, comum)
    await esperar(Session.ARRUMACAO_POR_VEZ_MS * (Session.ARRUMACAO_VEZES + 1) + ESCUTA + 3_000)

    const cascatas = aparelhos.map((aparelho, i) => aparelho.session.estatisticasDaArrumacao.cascatas - antes[i]!)
    const porAparelho = vigias.map((vigia) => vigia.porTipo.get("role.assign") ?? 0)
    console.log(`cascatas por aparelho: ${cascatas.join(" ")}; role.assign por aparelho: ${porAparelho.join(" ")}`)
    expect(cascatas.reduce((a, b) => a + b, 0)).toBe(1)
    expect(soma(vigias, "room.created")).toBeLessThanOrEqual(1)
    expect(soma(vigias, "role.assign")).toBeLessThanOrEqual(atribuicoesDeUmaCascata(ana, comum))
    expect(soma(vigias, "channel.meta")).toBeLessThanOrEqual(ana.session.roomsOf(comum).length)
  }, 240_000)

  it("o primeiro aparelho demora a pôr a primeira trama no fio: os outros não falam por cima", async () => {
    const { ana, bruno, carla, aparelhos, comum } = await salaComTresAdministradores(false)
    const vigias = aparelhos.map((aparelho) => vigiar(aparelho, comum))
    // As in production: the first send waits for the group's turn and a whole vault write.
    let primeira = true
    vigias[0]!.antes = async () => {
      if (!primeira) return
      primeira = false
      await esperar(Session.ARRUMACAO_POR_VEZ_MS * Session.ARRUMACAO_VEZES + 500)
    }
    const antes = aparelhos.map((aparelho) => aparelho.session.estatisticasDaArrumacao.cascatas)

    await evaEntraEFicaComTudo(ana, comum)
    await esperar(Session.ARRUMACAO_POR_VEZ_MS * (Session.ARRUMACAO_VEZES + 1) + ESCUTA + 3_000)

    const cascatas = aparelhos.map((aparelho, i) => aparelho.session.estatisticasDaArrumacao.cascatas - antes[i]!)
    console.log(`cascatas (Ana, Bruno, Carla): ${cascatas.join(" ")}`)
    expect(cascatas.reduce((a, b) => a + b, 0)).toBe(1)
    expect(soma(vigias, "role.assign")).toBeLessThanOrEqual(atribuicoesDeUmaCascata(ana, comum))
    expect(bruno.session.mayEditChannel(comum) && carla.session.mayEditChannel(comum)).toBe(true)
  }, 240_000)

  it("quem diz a cascata cai a meio: outro administrador retoma, e quem entrou fica com o estado", async () => {
    Session.ARRUMACAO_VIGIA_MS = 8_000
    const { ana, bruno, carla, aparelhos, comum } = await salaComTresAdministradores(false)
    const vigias = aparelhos.map((aparelho) => vigiar(aparelho, comum))
    // Ana drops right before the rooms, the last part: the newcomer has the authority, and no room.
    let caiu = false
    vigias[0]!.antes = async (payload) => {
      if (caiu || !Array.isArray(payload) || !(payload as readonly Payload[]).some((p) => p.t === "channel.meta")) return
      caiu = true
      ana.session.disconnect()
      throw new Error("a Ana caiu")
    }
    const antes = [bruno, carla].map((admin) => admin.session.estatisticasDaArrumacao.cascatas)
    const inicio = Date.now()

    await evaEntraEFicaComTudo(ana, comum, Session.ARRUMACAO_VIGIA_MS + 30_000)
    const demorou = Date.now() - inicio
    await esperar(Session.ARRUMACAO_POR_VEZ_MS * Session.ARRUMACAO_VEZES + ESCUTA + 3_000)

    const cascatas = [bruno, carla].map((admin, i) => admin.session.estatisticasDaArrumacao.cascatas - antes[i]!)
    const retomas = [bruno, carla].map((admin) => admin.session.estatisticasDaArrumacao.retomas)
    console.log(`a Eva ficou com tudo em ${demorou} ms; cascatas (Bruno, Carla): ${cascatas.join(" ")}; vigias que retomaram: ${retomas.join(" ")}`)
    expect(caiu).toBe(true)
    expect(cascatas.reduce((a, b) => a + b, 0)).toBe(1)
  }, 240_000)
})
