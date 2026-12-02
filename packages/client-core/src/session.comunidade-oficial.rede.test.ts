import { afterEach, describe, expect, it } from "vitest"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "../../../apps/server/src/sala-publica.js"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../../../apps/server/testes/cliente-de-teste.js"
import { mensagemAEnviar } from "./mensagemAEnviar.js"

/**
 * The official Orwell community in 1.4.0 (decisions D2 FINAL and the
 * encryption rule of 2026-12-01), end to end with a real server:
 *
 * - its text rooms are the public room: any member reads them, and the server holds them;
 * - a room given to roles is born private: its own MLS group, a child of the public
 *   room; a role holder is seated, a member without the role holds nothing of it;
 * - a profile never goes to the public room.
 *
 * Voice rooms of the public room (small MLS groups) have their own test:
 * `session.sala-publica-voz.rede.test.ts`.
 */

let servidor: ServidorDeTeste | undefined
let contas: ContaDeTeste[] = []

afterEach(async () => {
  desligarContas(contas)
  contas = []
  await servidor?.fechar()
  servidor = undefined
})

const NOME_SECRETO = "sala-da-equipa-zeta"

const corpos = (conta: ContaDeTeste, canal: string): string[] =>
  conta.session
    .history(canal)
    .map((entrada) => (entrada.payload as { body?: unknown }).body)
    .filter((corpo): corpo is string => typeof corpo === "string")

const dizer = (conta: ContaDeTeste, canal: string, id: string, corpo: string, room?: string): Promise<void> =>
  conta.session.send(canal, mensagemAEnviar(corpo, room, undefined, { id, sentAt: Date.now() }))

describe("the official community: public text rooms, private role rooms, no profiles in the clear", () => {
  it("a room given to a role is a private child of the public room; text rooms stay public; profiles stay out", async () => {
    servidor = await levantarServidor({
      salaPublica: { ...CONFIG_DA_SALA_PUBLICA_POR_OMISSAO, enviosPorMinuto: 10_000, leiturasPorMinuto: 10_000 },
    })
    const s = servidor
    contas = await contasDeTeste(s, ["ana"])
    const ana = contas[0] as ContaDeTeste
    await ate(() => ana.session.salaPublica.juntos, "Ana joined the public room")
    contas.push(...(await contasDeTeste(s, ["bruno", "carla"])))
    const [, bruno, carla] = contas as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
    await ate(() => bruno.session.salaPublica.juntos && carla.session.salaPublica.juntos, "Bruno and Carla joined")
    expect(ana.session.salaPublica.fundador).toBe(ana.address)

    // Text rooms: public. Carla reads Ana with no group shared.
    await dizer(ana, s.sala, "oficial-0001", "no-salao-publico")
    await ate(() => corpos(carla, s.sala).includes("no-salao-publico"), "Carla reads the public text room")

    // A profile never goes to the public room: Carla shares no group with Ana and learns no name.
    await ana.session.updateProfile({ displayName: "Ana Oficial", donations: [] })
    await dizer(ana, s.sala, "oficial-0002", "depois-do-perfil")
    await ate(() => corpos(carla, s.sala).includes("depois-do-perfil"), "Carla reads the next line")
    expect(JSON.stringify(carla.vault.contents)).not.toContain("Ana Oficial")

    // A role, held by Bruno only.
    await ana.session.defineRole(s.sala, { role: "equipa", name: "Equipa", powers: [] })
    await ana.session.assignRoles(s.sala, bruno.address, ["equipa"])
    await ate(() => bruno.session.rolesFor(s.sala, bruno.address).includes("equipa"), "Bruno knows his role")

    // A room given to that role, with no choice made: in the official community it is born private.
    const { canal: filho, privada } = await ana.session.salasPrivadas.criarSalaD2(
      s.sala,
      { room: "equipa", name: NOME_SECRETO, kind: "text", position: 100 },
      { cargos: ["equipa"] },
    )
    expect(privada).toBe(true)
    expect(filho).not.toBe(s.sala)
    await dizer(ana, filho, "oficial-0003", "so-para-a-equipa", "equipa")

    await ate(() => bruno.session.channels.includes(filho), "Bruno is seated in the role room", 60_000)
    await ate(() => bruno.session.salasPrivadas.paiDe(filho) === s.sala, "Bruno knows its community is the public room")
    await ate(() => corpos(bruno, filho).includes("so-para-a-equipa"), "Bruno reads the role room", 30_000)

    // Carla, without the role, holds nothing of it: no address, no name, no line.
    await dizer(ana, s.sala, "oficial-0004", "marca-final")
    await ate(() => corpos(carla, s.sala).includes("marca-final"), "Carla is up to date")
    const daCarla = JSON.stringify({ cofre: carla.vault.contents, canais: carla.session.channels })
    expect(daCarla).not.toContain(filho)
    expect(daCarla).not.toContain(NOME_SECRETO)
    expect(daCarla).not.toContain("so-para-a-equipa")
    // And nothing of the role room reached the public room's log.
    expect(corpos(carla, s.sala)).not.toContain("so-para-a-equipa")
  }, 180_000)
})
