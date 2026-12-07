import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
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
 * The public room fixes of 1.4.5, with real sessions against a real server.
 *
 * - names by sealed relay (F3): a newcomer gets the founder's name, the founder
 *   gets the newcomer's, and a newcomer gets the name of somebody offline from
 *   a third member; no name is ever in clear on the server (database, logs);
 * - tickets from a newcomer to staff and back (F1);
 * - "is typing" in the public room (F7);
 * - a fresh device folds the stored state in passes (D2, F5);
 * - an account that did not tick the box joins later and is in (F4, core side).
 *
 * The accounts share NO MLS group: the public room is all they have in common.
 */

vi.setConfig({ testTimeout: 120_000 })

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []
const escritas: string[] = []
const escrever = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) }

afterEach(async () => {
  process.stdout.write = escrever.out
  process.stderr.write = escrever.err
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

/** Every line the process writes, kept to look for names in the server's logs. */
function ouvirOsRegistos(): void {
  escritas.length = 0
  const apanhar =
    (original: typeof process.stdout.write) =>
    (pedaco: unknown, ...resto: unknown[]): boolean => {
      escritas.push(String(pedaco))
      return (original as (...a: unknown[]) => boolean)(pedaco, ...resto)
    }
  process.stdout.write = apanhar(escrever.out) as typeof process.stdout.write
  process.stderr.write = apanhar(escrever.err) as typeof process.stderr.write
}

async function subir(): Promise<ServidorDeTeste> {
  servidor = await levantarServidor({
    salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000, leiturasPorMinuto: 10_000 },
  })
  return servidor
}

async function conta(s: ServidorDeTeste, nome: string, opcoes: { salaComum?: boolean } = {}): Promise<ContaDeTeste> {
  const [nova] = await contasDeTeste(s, [nome.toLowerCase()], opcoes)
  const c = nova as ContaDeTeste
  contas.push(c)
  // A name nobody else could have written: it is what the server must never hold in clear.
  await c.session.updateProfile({ displayName: nome, donations: [] })
  return c
}

const nomeEm = (quem: ContaDeTeste, de: ContaDeTeste): unknown => quem.vault.contents.directory[de.address]?.payload["displayName"]

/** The server's database and its WAL, as bytes on disk. */
function bytesDoServidor(s: ServidorDeTeste): string {
  const pasta = dirname(s.baseDeDados)
  const ler = (caminho: string): string[] =>
    readdirSync(caminho, { withFileTypes: true }).flatMap((entrada) =>
      entrada.isDirectory() ? ler(join(caminho, entrada.name)) : [readFileSync(join(caminho, entrada.name)).toString("latin1")],
    )
  return ler(pasta).join("\n")
}

let ids = 0
const mensagem = (texto: string) => ({ t: "message" as const, id: `n-${++ids}-${Date.now()}`, sentAt: Date.now(), body: texto, attachments: [], links: [], mentions: [] })

describe("public room 1.4.5: names by sealed relay (option A)", () => {
  it("newcomer gets the founder's name, the founder the newcomer's, and an offline member's name comes from a third member; never in clear on the server", async () => {
    const s = await subir()
    ouvirOsRegistos()
    const ana = await conta(s, "AnaQx7Fund")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    const carla = await conta(s, "CarlaQx7Ter")
    await ate(() => carla.session.salaPublica.juntos, "Carla joined")
    await ana.session.send(s.sala, mensagem("olá a todos"))
    const novo = await conta(s, "NovoQx7Rec")
    await ate(() => novo.session.salaPublica.juntos, "the newcomer joined")

    // Both ways, with no group in common.
    await ate(() => nomeEm(novo, ana) === "AnaQx7Fund", "the newcomer shows the founder's name", 60_000)
    await ate(() => nomeEm(ana, novo) === "NovoQx7Rec", "the founder shows the newcomer's name", 60_000)
    await ate(() => nomeEm(novo, carla) === "CarlaQx7Ter", "the newcomer shows the third member's name", 60_000)
    // The third member holds the founder's SIGNED name, to answer for her later.
    await ate(() => carla.session.nomesPublicosAssinados.has(ana.address), "the third member holds the founder's signed name", 60_000)

    // The founder goes away. A second newcomer still gets her name: from a member who holds it.
    ana.session.disconnect()
    const outro = await conta(s, "OutroQx7Che")
    await ate(() => outro.session.salaPublica.juntos, "the second newcomer joined")
    await ate(() => nomeEm(outro, ana) === "AnaQx7Fund", "the second newcomer shows the offline founder's name", 60_000)

    // Nothing of the names on the server: not in the database (WAL included), not in a line it wrote.
    const disco = bytesDoServidor(s)
    const linhas = escritas.join("\n")
    for (const nome of ["AnaQx7Fund", "CarlaQx7Ter", "NovoQx7Rec", "OutroQx7Che", "Qx7"]) {
      expect(disco.includes(nome), `${nome} on the server's disk`).toBe(false)
      expect(linhas.includes(nome), `${nome} in a log line`).toBe(false)
    }
    expect(s.enclave.salaPublica?.metricas().respostasDeNomes).toBeGreaterThan(0)
  })
})

describe("public room 1.4.5: tickets, typing, state, joining later", () => {
  it("a newcomer opens a ticket; the founder takes it and answers; the newcomer reads the answer (F1)", async () => {
    const s = await subir()
    const ana = await conta(s, "Ana")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    const novo = await conta(s, "Novo")
    await ate(() => novo.session.salaPublica.juntos, "the newcomer joined")
    // 1.4.4: "not a member of this channel" (Erro 301 on screen).
    const id = await novo.session.openTicket(s.sala, "", "Não vejo os nomes")
    await ate(() => ana.session.ticketsOf(s.sala, "").some((t) => t.id === id), "the founder sees the ticket")
    await ana.session.takeTicket(s.sala, "", id)
    await ana.session.replyToTicket(s.sala, "", id, "Já vamos ver")
    await ate(
      () => novo.session.ticketThreadOf(s.sala, "", id).some((linha) => JSON.stringify(linha).includes("Já vamos ver")),
      "the newcomer reads the answer",
    )
    await ate(() => novo.session.ticketsOf(s.sala, "").find((t) => t.id === id)?.state === "working", "the newcomer sees it taken")
    await novo.session.setTicketState(s.sala, "", id, "closed")
    await ate(() => ana.session.ticketsOf(s.sala, "").find((t) => t.id === id)?.state === "closed", "closed by its author")
    await novo.session.setNickname(s.sala, novo.address, "Novinho")
    await ate(() => ana.session.nicknamesOf(s.sala)[novo.address] === "Novinho", "a nickname in the public room")
  })

  it('"is typing" reaches the others in the public room (F7)', async () => {
    const s = await subir()
    const ana = await conta(s, "Ana")
    const bruno = await conta(s, "Bruno")
    await ate(() => ana.session.salaPublica.juntos && bruno.session.salaPublica.juntos, "both joined")
    const vistos: string[] = []
    bruno.session.on("typing", (evento) => {
      if (evento.channel === s.sala) vistos.push(evento.from)
    })
    await ana.session.sinalizarEscrita(s.sala)
    await ate(() => vistos.includes(ana.address), "Bruno sees Ana typing")
  })

  it("a fresh device folds the stored state in passes: a role made by an admin survives his re-assignment (D2, F5)", async () => {
    const s = await subir()
    const ana = await conta(s, "Ana")
    await ate(() => ana.session.salaPublica.juntos && ana.session.salaPublica.fundador === ana.address, "Ana founded the room")
    const bruno = await conta(s, "Bruno")
    await ate(() => bruno.session.salaPublica.juntos, "Bruno joined")
    await ana.session.defineRole(s.sala, { role: "extra", name: "Extra", powers: [], rank: 2 })
    await ana.session.assignRole(s.sala, bruno.address, true)
    await ate(() => bruno.session.mayModerate(s.sala), "Bruno is an admin")
    await bruno.session.defineRole(s.sala, { role: "ajuda", name: "Ajuda", powers: [], rank: 1 })
    await ate(() => ana.session.rolesOf(s.sala).some((cargo) => cargo.role === "ajuda"), "Ana sees Bruno's role")
    // The founder re-assigns Bruno: his assignment now sits after the role he made.
    const dele = ana.session.rolesFor(s.sala, bruno.address)
    await ana.session.assignRoles(s.sala, bruno.address, [...dele, "extra"])
    await ate(() => bruno.session.rolesFor(s.sala, bruno.address).includes("extra"), "the new assignment arrived")
    const carla = await conta(s, "Carla")
    await ate(() => carla.session.salaPublica.juntos, "Carla joined")
    await ate(() => carla.session.rolesOf(s.sala).some((cargo) => cargo.role === "ajuda"), "the fresh device has Bruno's role")
    expect(carla.session.rolesFor(s.sala, bruno.address).sort()).toEqual([...dele, "extra"].sort())
  })

  it("an account that did not tick the box joins later and is in, with the rooms (F4)", async () => {
    const s = await subir()
    const ana = await conta(s, "Ana")
    await ate(() => ana.session.salaPublica.juntos, "Ana joined")
    await ana.session.send(s.sala, mensagem("bem-vindos"))
    const fora = await conta(s, "Fora", { salaComum: false })
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(fora.session.salaPublica.juntos).toBe(false)
    // What the Join dialog does with an invite to Orwell when the person is not in the community.
    await fora.session.escolherSalaComum(true)
    await ate(() => fora.session.salaPublica.juntos && fora.session.channels.includes(s.sala), "in the Orwell community")
    await ate(
      () => fora.session.history(s.sala).some((entrada) => entrada.payload.t === "message" && entrada.payload.body === "bem-vindos"),
      "reads the room",
    )
  })
})
