import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { moradaDeSala } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import {
  ate,
  contasDeTeste,
  desligarContas,
  divergencias,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Explore through real sessions (1.4.9, slice 5; T35, T36, T38, T40, T41, T45b).
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor({ explorar: true })
}, 30_000)
afterEach(() => desligarContas(abertas.splice(0)))
afterAll(async () => {
  await servidor?.fechar()
})

async function comunidade(dono: ContaDeTeste, outros: ContaDeTeste[], nome = "Café"): Promise<string> {
  const canal = moradaDeSala(servidor.casa)
  await dono.session.createSpace(canal, [], nome)
  await ate(() => dono.session.founderOf(canal) === dono.address, "founded")
  for (const outro of outros) {
    await dono.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  return canal
}

describe("Explore in the core", { timeout: 240_000 }, () => {
  it("T35: the founder publishes; a stranger reads, verifies and sees name, description and count; after withdraw nothing is left", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!], "Clube do Café")
    expect(ana!.session.explore().available()).toBe(true)
    expect(ana!.session.explore().canManage(canal)).toBe(true)
    expect(await ana!.session.explore().freeSlots()).toBe(4)
    await ana!.session.explore().publish(canal, { description: "Grãos e conversa" })
    expect(await ana!.session.explore().freeSlots()).toBe(3)
    const { listings, rejected } = await zé!.session.explore().index()
    const meu = listings.find((l) => l.canal === canal)
    expect(rejected).toBe(0)
    expect(meu).toMatchObject({ nome: "Clube do Café", descricao: "Grãos e conversa", membros: 2 })
    expect((await ana!.session.explore().stateOf(canal))?.estado).toBe("visivel")
    await ana!.session.explore().withdraw(canal)
    expect((await zé!.session.explore().index()).listings.some((l) => l.canal === canal)).toBe(false)
    expect(servidor.enclave.store.explorar.anuncioDe(canal)).toBeUndefined()
  })

  it("T36: an admin publishes with a proof built from the device's own book; a plain member's honest core throws 372 before any request", async () => {
    const [ana, bruno, carla] = await contasDeTeste(servidor, ["Ana", "Bruno", "Carla"], { salaComum: false })
    abertas.push(ana!, bruno!, carla!)
    const canal = await comunidade(ana!, [bruno!, carla!])
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => bruno!.session.explore().canManage(canal), "Bruno may manage", 30_000)
    await bruno!.session.explore().publish(canal, { description: "pelo admin" })
    expect(servidor.enclave.store.explorar.anuncioDe(canal)?.signer).toBe(bruno!.address)
    expect(carla!.session.explore().canManage(canal)).toBe(false)
    await expect(carla!.session.explore().publish(canal, { description: "x" })).rejects.toThrow("you may not change this community in explore")
  })

  it("T38: the server rewrites a listing: every reader drops it and counts it", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.explore().publish(canal, { description: "verdade" })
    const db = new DatabaseSync(servidor.baseDeDados)
    try {
      const linha = db.prepare("SELECT anuncio FROM explorar_anuncios WHERE channel = ?").get(canal) as { anuncio: string }
      db.prepare("UPDATE explorar_anuncios SET anuncio = ? WHERE channel = ?").run(linha.anuncio.replace("verdade", "mentira"), canal)
    } finally {
      db.close()
    }
    const lido = await zé!.session.explore().index()
    expect(lido.listings.some((l) => l.canal === canal)).toBe(false)
    expect(lido.rejected).toBeGreaterThanOrEqual(1)
  })

  it("T40: the cap through real sessions: the 5th throws 373; withdraw one and it passes", async () => {
    const [ana, ...outros] = await contasDeTeste(servidor, ["Ana", "B1", "B2", "B3", "B4", "B5"], { salaComum: false })
    abertas.push(ana!, ...outros)
    const canais: string[] = []
    for (const outro of outros) canais.push(await comunidade(ana!, [outro]))
    for (let i = 0; i < 4; i++) {
      await ana!.session.explore().publish(canais[i]!, { description: `c${i}` })
      expect(await ana!.session.explore().freeSlots()).toBe(3 - i)
    }
    await expect(ana!.session.explore().publish(canais[4]!, { description: "c4" })).rejects.toThrow("too many public communities")
    await ana!.session.explore().withdraw(canais[0]!)
    await ana!.session.explore().publish(canais[4]!, { description: "c4" })
  })

  it("T41: a stranger joins from the listing with nobody online, and is a member at once", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.explore().publish(canal, { description: "entra" })
    const listing = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    ana!.session.disconnect()
    bruno!.session.disconnect()
    expect(await zé!.session.explore().join(listing)).toBe(canal)
    expect(zé!.session.channels).toContain(canal)
    await ana!.session.connect()
    await ate(() => ana!.session.membersOf(canal).map(String).includes(zé!.address), "Ana sees Zé", 30_000)
    await ate(() => divergencias([ana!, zé!], canal).filter((t) => t !== "perfil").length === 0, "Ana and Zé agree (Bruno is offline)", 30_000)
  })

  it("T45b: a server without Explore: not available, and every call throws 371 with no request", async () => {
    const outro = await levantarServidor()
    try {
      const [ana] = await contasDeTeste(outro, ["Ana"], { salaComum: false })
      abertas.push(ana!)
      expect(ana!.session.explore().available()).toBe(false)
      await expect(ana!.session.explore().index()).rejects.toThrow("explore is not available on this server")
    } finally {
      desligarContas(abertas.splice(0))
      await outro.fechar()
    }
  })

  it("T64 (core): a stranger reports a listing; the server keeps it with the listing's text, verified", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.explore().publish(canal, { description: "denunciável" })
    const listing = (await zé!.session.explore().index()).listings.find((l) => l.canal === canal)!
    await expect(zé!.session.explore().report(listing, { motivo: 2, nota: "", boaFe: false })).rejects.toThrow("the report needs the good-faith confirmation")
    await zé!.session.explore().report(listing, { motivo: 2, nota: "", boaFe: true })
    const { readdirSync, readFileSync } = await import("node:fs")
    const { join } = await import("node:path")
    const pasta = join(servidor.baseDeDados, "..", "denuncias")
    const guardadas = readdirSync(pasta).filter((f) => f.endsWith(".json") && f !== "fila.json").map((f) => JSON.parse(readFileSync(join(pasta, f), "utf8")) as { anuncio?: string; verificacao: { geral: string }; corpo: { canal: string } })
    const minha = guardadas.find((d) => d.corpo.canal === canal)!
    expect(minha.verificacao.geral).toBe("verificada")
    expect(minha.anuncio).toBeDefined()
  })
})
