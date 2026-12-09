import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { moradaDeSala } from "@enclave/protocol"
import {
  ate,
  contasDeTeste,
  desligarContas,
  divergencias,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { CARGO_FUNDADOR, ERRO_SO_O_FUNDADOR_MUDA_O_CARGO } from "./sessao/cargoDoFundador.js"

/**
 * The Founder role's name and colour (1.4.11), through real sessions.
 *
 * Ana founds; Bruno has `admin`; Carla is a plain member. Only Ana may rename
 * and recolour the Founder role. Bruno and Carla play altered clients: they
 * call the low-level `send` with the record the honest core never lets them
 * send. Every receiving device (Ana's, the other member's, and the forger's
 * own) ignores it, and the founder's choice stays. A newcomer gets the choice
 * from the Welcome portrait.
 *
 * See `sessao/cargoDoFundador.ts`.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function comunidade(dono: ContaDeTeste, outros: ContaDeTeste[]): Promise<string> {
  const canal = moradaDeSala(servidor.casa)
  await dono.session.createSpace(canal, [], "Clube")
  await ate(() => dono.session.founderOf(canal) === dono.address, "founded")
  for (const outro of outros) {
    await dono.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  return canal
}

/** The forger's record has landed on `quem`: a marker sent after it arrives too (MLS keeps order). */
async function depoisDe(forjador: ContaDeTeste, quem: readonly ContaDeTeste[], canal: string): Promise<void> {
  const marca = `marca-${Math.random().toString(36).slice(2)}`
  await forjador.session.send(canal, { t: "message", id: crypto.randomUUID(), sentAt: Date.now(), body: marca, attachments: [], mentions: [], links: [] })
  for (const conta of quem) {
    await ate(() => (conta.vault.contents.history[canal] ?? []).some((m) => (m.payload as { body?: unknown }).body === marca), `${conta.nome} has the marker`, 30_000)
  }
  await espera(300)
}

/** A `role.define` for the Founder role, as an altered client writes it by hand. */
function forjado(nome: string, cor: string, extra: Record<string, unknown> = {}) {
  return {
    t: "role.define" as const,
    role: CARGO_FUNDADOR,
    name: nome,
    colour: cor,
    powers: [],
    position: 0,
    removed: true,
    // Far in the future: it would win any timestamp race if a receiver let it in.
    definedAt: Date.now() + 3_600_000,
    ...extra,
  }
}

describe("the Founder role's name and colour (1.4.11)", { timeout: 240_000 }, () => {
  it("only the founder renames and recolours it; every device ignores an admin's and a member's forgery", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!)
    const todos = [ana!, bruno!, carla!]
    const canal = await comunidade(ana!, [bruno!, carla!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => bruno!.session.rolesFor(canal, bruno!.address).includes("admin"), "Bruno is admin", 30_000)

    // Default: nothing set.
    for (const conta of todos) expect(conta.session.founderRole(canal)).toBeNull()

    // The founder renames and recolours: every member sees it.
    await ana!.session.setFounderRole(canal, { name: "Chefe", colour: "ambar" })
    for (const conta of todos) {
      await ate(() => conta.session.founderRole(canal)?.name === "Chefe", `${conta.nome} reads the founder's name`, 30_000)
      expect(conta.session.founderRole(canal)).toEqual({ name: "Chefe", colour: "ambar" })
    }

    // The honest core refuses for anyone else, before any send.
    await expect(bruno!.session.setFounderRole(canal, { name: "Bruno manda", colour: "vermelho" })).rejects.toThrow(ERRO_SO_O_FUNDADOR_MUDA_O_CARGO)
    await expect(carla!.session.setFounderRole(canal, { name: "Carla manda" })).rejects.toThrow(ERRO_SO_O_FUNDADOR_MUDA_O_CARGO)

    // An admin on an altered client: the same change, by hand.
    await bruno!.session.send(canal, forjado("Bruno manda", "vermelho"))
    await depoisDe(bruno!, [ana!, carla!], canal)
    // A plain member on an altered client: as a live role with powers, and as the name only.
    await carla!.session.send(canal, forjado("Carla manda", "azul", { removed: false, powers: ["expulsar", "gerircargos"], rank: 99 }))
    await carla!.session.send(canal, forjado("Carla outra vez", "verde", { definedAt: Date.now() + 7_200_000 }))
    await depoisDe(carla!, [ana!, bruno!], canal)

    for (const conta of todos) {
      expect(conta.session.founderRole(canal), `${conta.nome} keeps the founder's choice`).toEqual({ name: "Chefe", colour: "ambar" })
      // Never a declared role, and never a power.
      expect(conta.session.rolesOf(canal).some((papel) => papel.role === CARGO_FUNDADOR)).toBe(false)
      expect(conta.session.powersOf(canal, carla!.address)).not.toContain("expulsar")
    }
    expect(divergencias(todos, canal)).toEqual([])

    // The founder changes it again, and resets the colour: everyone follows.
    await ana!.session.setFounderRole(canal, { name: "Fundadora" })
    for (const conta of todos) await ate(() => conta.session.founderRole(canal)?.name === "Fundadora", `${conta.nome} follows`, 30_000)
    for (const conta of todos) expect(conta.session.founderRole(canal)).toEqual({ name: "Fundadora" })

    // A newcomer gets it from the Welcome portrait, and the forgeries never.
    const [dora] = await contasDeTeste(servidor, ["Dora"], { salaComum: false })
    abertas.push(dora!)
    await ana!.session.seat(canal, dora!.address)
    await ate(() => dora!.session.channels.includes(canal), "Dora seated", 30_000)
    await ate(() => dora!.session.founderRole(canal)?.name === "Fundadora", "Dora reads the founder's name", 30_000)
    expect(dora!.session.founderRole(canal)).toEqual({ name: "Fundadora" })
    await ate(() => divergencias([...todos, dora!], canal).length === 0, "all four agree", 30_000)
  })

  it("an empty name goes back to the default, and the honest core keeps the role out of defineRole and deleteRole", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.setFounderRole(canal, { name: "Chefe", colour: "rosa" })
    await ate(() => bruno!.session.founderRole(canal)?.name === "Chefe", "Bruno reads it", 30_000)
    await ana!.session.setFounderRole(canal, { name: "  " })
    await ate(() => bruno!.session.founderRole(canal) === null, "Bruno is back to the default", 30_000)
    expect(ana!.session.founderRole(canal)).toBeNull()
    await expect(ana!.session.defineRole(canal, { role: CARGO_FUNDADOR, name: "x", powers: [] })).rejects.toThrow("the founder role is built in")
    await expect(ana!.session.deleteRole(canal, CARGO_FUNDADOR)).rejects.toThrow("the founder role is built in")
  })
})
