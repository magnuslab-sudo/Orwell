import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { ROTAS_DO_EXPLORAR, moradaDeSala } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import {
  ate,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * The listing state of many communities in one request (1.4.11, T62 core): what a member's
 * app reads to say "This community is public in Explore." Only communities, at most 50, one
 * `estado` request, and the server answers only where the account is seated.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor({ explorar: true })
}, 30_000)
afterEach(() => {
  vi.restoreAllMocks()
  desligarContas(abertas.splice(0))
})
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

/** Count the requests to the `estado` route and keep their bodies. */
function contarEstados(): { pedidos: () => { canais: string[] }[] } {
  const corpos: { canais: string[] }[] = []
  const original = globalThis.fetch
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, init) => {
    const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url
    if (url.endsWith(ROTAS_DO_EXPLORAR.estado) && typeof init?.body === "string") {
      corpos.push((JSON.parse(init.body) as { corpo: { canais: string[] } }).corpo)
    }
    return original(entrada, init)
  })
  return { pedidos: () => corpos }
}

describe("Explore: listed states of many communities", { timeout: 240_000 }, () => {
  it("a member reads, in one request, which of its communities are listed; a private one and a direct are not in the answer", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const publica = await comunidade(ana!, [bruno!], "Pública")
    const privada = await comunidade(ana!, [bruno!], "Privada")
    await ana!.session.explore().publish(publica, { description: "aberta" })
    const contagem = contarEstados()
    const lidos = await bruno!.session.explore().listedStates([publica, privada, "!self-qualquer:casa", "@ana:casa"])
    expect(Object.keys(lidos)).toEqual([publica])
    expect(lidos[publica]).toMatchObject({ estado: "visivel", signer: ana!.address })
    expect(contagem.pedidos()).toHaveLength(1)
    // Only communities go to the server: never a direct or an unknown channel.
    expect(contagem.pedidos()[0]!.canais.sort()).toEqual([publica, privada].sort())
  })

  it("at most 50 communities in the one request; none at all sends nothing", async () => {
    const [ana] = await contasDeTeste(servidor, ["Ana"], { salaComum: false })
    abertas.push(ana!)
    const canal = await comunidade(ana!, [])
    const contagem = contarEstados()
    expect(await ana!.session.explore().listedStates([])).toEqual({})
    expect(contagem.pedidos()).toHaveLength(0)
    expect(await ana!.session.explore().listedStates(Array.from({ length: 60 }, () => canal))).toEqual({})
    expect(contagem.pedidos()).toHaveLength(1)
    expect(contagem.pedidos()[0]!.canais.length).toBeLessThanOrEqual(50)
  })

  it("a stranger who is not seated learns nothing about a listed community", async () => {
    const [ana, bruno, zé] = await contasDeTeste(servidor, ["Ana", "Bruno", "Zé"], { salaComum: false })
    abertas.push(ana!, bruno!, zé!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.explore().publish(canal, { description: "aberta" })
    expect(await zé!.session.explore().listedStates([canal])).toEqual({})
  })

  it("a listing the server changed after it was signed does not count as listed", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await comunidade(ana!, [bruno!])
    await ana!.session.explore().publish(canal, { description: "verdade" })
    const db = new DatabaseSync(servidor.baseDeDados)
    try {
      const linha = db.prepare("SELECT anuncio FROM explorar_anuncios WHERE channel = ?").get(canal) as { anuncio: string }
      db.prepare("UPDATE explorar_anuncios SET anuncio = ? WHERE channel = ?").run(linha.anuncio.replace("verdade", "mentira"), canal)
    } finally {
      db.close()
    }
    expect(await bruno!.session.explore().listedStates([canal])).toEqual({})
  })
})
