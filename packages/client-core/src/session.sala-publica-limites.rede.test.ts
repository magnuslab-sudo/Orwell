import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The public room at PRODUCTION limits (1.4.7, U9).
 *
 * The other public-room batteries lift the send and read buckets
 * (`enviosPorMinuto: 10_000`), so they prove the flows only with the limits out
 * of the way. This file is their twin: the same core flows (join, send, state
 * changes, names, typing, a newcomer reading the state) with the server's
 * defaults, untouched. A flow that needs more than a bucket fails here first.
 * `scripts/verificar-limites-dos-testes.mjs` checks that this file lifts nothing.
 */

vi.setConfig({ testTimeout: 180_000 })

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

/** The server with the public room at its defaults. Only the key is left empty (made on start). */
async function subir(): Promise<ServidorDeTeste> {
  servidor = await levantarServidor({ salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } })
  return servidor
}

async function conta(s: ServidorDeTeste, nome: string): Promise<ContaDeTeste> {
  const [nova] = await contasDeTeste(s, [nome.toLowerCase()])
  const c = nova as ContaDeTeste
  contas.push(c)
  await c.session.updateProfile({ displayName: nome, donations: [] })
  return c
}

const nomeEm = (quem: ContaDeTeste, de: ContaDeTeste): unknown => quem.vault.contents.directory[de.address]?.payload["displayName"]
const corpos = (c: ContaDeTeste, sala: string): string[] =>
  c.session
    .history(sala)
    .map((entrada) => (entrada.payload.t === "message" ? entrada.payload.body : null))
    .filter((corpo): corpo is string => corpo !== null)
const recusas = (s: ServidorDeTeste): Record<string, number> => s.enclave.salaPublica?.metricas().recusados ?? {}

let ids = 0
const mensagem = (texto: string) => ({ t: "message" as const, id: `lim-${++ids}-${Date.now()}`, sentAt: Date.now(), body: texto, attachments: [], links: [], mentions: [] })

describe("public room at production limits (1.4.7)", () => {
  it("the server runs the defaults: the 31st send in a minute is refused (the bucket is really on)", async () => {
    const s = await subir()
    expect(CONFIG_DA_SALA_PUBLICA_POR_OMISSAO).toMatchObject({ enviosPorMinuto: 30, leiturasPorMinuto: 120, efemerosPorMinuto: 10 })
    const ana = await conta(s, "AnaLim0")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined", 30_000)
    let enviadas = 0
    let recusada = false
    for (let i = 0; i < 40 && !recusada; i++) {
      try {
        await ana.session.send(s.sala, mensagem(`balde ${i}`))
        enviadas += 1
      } catch {
        recusada = true
      }
    }
    expect(recusada).toBe(true)
    expect(enviadas).toBeLessThanOrEqual(30)
    expect(recusas(s)["pub-ritmo"]).toBeGreaterThan(0)
  })

  it("join, send 20 messages, deliver, names both ways and typing, with no rate refusal", async () => {
    const s = await subir()
    const ana = await conta(s, "AnaLim1")
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    const bruno = await conta(s, "BrunoLim1")
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined", 30_000)

    for (let i = 0; i < 20; i++) await ana.session.send(s.sala, mensagem(`limite ${i}`))
    await ate(() => [...Array(20).keys()].every((i) => corpos(bruno, s.sala).includes(`limite ${i}`)), "Bruno has all 20", 30_000)

    await ate(() => nomeEm(bruno, ana) === "AnaLim1", "Bruno shows Ana's name", 60_000)
    await ate(() => nomeEm(ana, bruno) === "BrunoLim1", "Ana shows Bruno's name", 60_000)

    const vistos: string[] = []
    bruno.session.on("typing", (evento) => {
      if (evento.channel === s.sala) vistos.push(evento.from)
    })
    await ana.session.sinalizarEscrita(s.sala)
    await ate(() => vistos.includes(ana.address), "Bruno sees Ana typing")
    expect(recusas(s)["pub-ritmo"] ?? 0).toBe(0)
  })

  it("state changes: roles defined, assigned and re-assigned, a nickname; a newcomer reads it all", async () => {
    const s = await subir()
    const ana = await conta(s, "AnaLim2")
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    const bruno = await conta(s, "BrunoLim2")
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined", 30_000)

    // A founder setting the room up: five roles, then Bruno given two of them.
    for (let i = 1; i <= 5; i++) await ana.session.defineRole(s.sala, { role: `papel${i}`, name: `Papel ${i}`, powers: [], rank: i })
    await ana.session.assignRole(s.sala, bruno.address, true)
    await ate(() => bruno.session.mayModerate(s.sala), "Bruno is an admin", 30_000)
    const dele = ana.session.rolesFor(s.sala, bruno.address)
    await ana.session.assignRoles(s.sala, bruno.address, [...dele, "papel1", "papel2"])
    await ate(() => bruno.session.rolesFor(s.sala, bruno.address).includes("papel2"), "Bruno has the new roles", 30_000)
    await bruno.session.defineRole(s.sala, { role: "ajuda", name: "Ajuda", powers: [], rank: 1 })
    await bruno.session.setNickname(s.sala, bruno.address, "Brunito")
    await ate(() => ana.session.nicknamesOf(s.sala)[bruno.address] === "Brunito", "Ana sees the nickname", 30_000)

    const carla = await conta(s, "CarlaLim2")
    await ate(() => carla.session.salaPublica.juntos, "Carla joined", 30_000)
    await ate(() => carla.session.rolesOf(s.sala).some((cargo) => cargo.role === "ajuda"), "Carla reads Bruno's role", 60_000)
    expect(carla.session.rolesOf(s.sala).filter((cargo) => cargo.role.startsWith("papel"))).toHaveLength(5)
    expect(carla.session.rolesFor(s.sala, bruno.address).sort()).toEqual([...dele, "papel1", "papel2"].sort())
    await ate(() => carla.session.nicknamesOf(s.sala)[bruno.address] === "Brunito", "Carla reads the nickname", 30_000)
    await ate(() => nomeEm(carla, ana) === "AnaLim2", "Carla shows Ana's name", 60_000)
    // State writes wait out a refusal (ESPERAS_DO_ESTADO); none should be needed for a setup this size.
    expect(recusas(s)["pub-ritmo"] ?? 0).toBe(0)
  })

  it("a newcomer joins a room with 20 messages and 6 roles and reads the newest page and the state, within the read bucket", async () => {
    const s = await subir()
    const ana = await conta(s, "AnaLim3")
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    for (let i = 1; i <= 6; i++) await ana.session.defineRole(s.sala, { role: `lim${i}`, name: `Lim ${i}`, powers: [], rank: i })
    for (let i = 0; i < 20; i++) await ana.session.send(s.sala, mensagem(`antes ${i}`))
    const novo = await conta(s, "NovoLim3")
    await ate(() => novo.session.salaPublica.juntos, "the newcomer joined", 30_000)
    await ate(() => corpos(novo, s.sala).includes("antes 19"), "the newest message", 30_000)
    await ate(() => novo.session.rolesOf(s.sala).filter((cargo) => cargo.role.startsWith("lim")).length === 6, "the six roles", 30_000)
    await ate(() => nomeEm(novo, ana) === "AnaLim3", "the founder's name", 60_000)
    expect(recusas(s)["pub-ritmo"] ?? 0).toBe(0)
  })

  it("the worst role reorder: 12 roles, bottom to top four times and top to bottom twice, sends one role a move, within the send bucket (1.4.7)", async () => {
    const s = await subir()
    const ana = await conta(s, "AnaLim4")
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room", 30_000)
    const bruno = await conta(s, "BrunoLim4")
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined", 30_000)
    const N = 12
    // Dense ranks N..1, as a 1.4.6 client leaves a reordered list.
    for (let i = 0; i < N; i++) await ana.session.defineRole(s.sala, { role: `ord${i}`, name: `Ord ${i}`, powers: [], rank: N - i })
    const ordem = (c: ContaDeTeste): string[] => c.session.rolesOf(s.sala).map((cargo) => cargo.role)
    await ate(() => ordem(bruno).length === N, "Bruno has the roles", 30_000)
    const enviados = (): number => s.enclave.salaPublica?.metricas().enviados ?? 0
    const porMovimento: number[] = []
    const moverPara = async (de: number, para: number): Promise<void> => {
      const nova = [...ordem(ana)]
      const [role] = nova.splice(de, 1)
      nova.splice(para, 0, role as string)
      const antes = enviados()
      await ana.session.reorderRoles(s.sala, nova)
      porMovimento.push(enviados() - antes)
      await ate(() => ordem(bruno).join() === nova.join(), "Bruno reads the new order", 30_000)
      expect(ordem(ana)).toEqual(nova)
    }
    for (let i = 0; i < 4; i++) await moverPara(N - 1, 0)
    for (let i = 0; i < 2; i++) await moverPara(0, N - 1)
    // One role.define a move, not N: 12 + 6 sends, far from the 30 a minute.
    expect(porMovimento).toEqual([1, 1, 1, 1, 1, 1])
    expect(recusas(s)["pub-ritmo"] ?? 0).toBe(0)
    // Every rank stays inside the locked places.
    for (const cargo of bruno.session.rolesOf(s.sala)) expect(cargo.rank).toBeGreaterThanOrEqual(0)
  })
})
