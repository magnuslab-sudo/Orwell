import { ROTAS_DO_EXPLORAR } from "@enclave/protocol"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { CONFIG_DA_SALA_PUBLICA_POR_OMISSAO } from "./sala-publica.js"

/**
 * The official community in Explore (1.4.13). Listings are signed and opt-in, with an
 * MLS invite link; the public community has neither, so it never showed. The server is its
 * authority by design: page 1 of the index carries it as `oficial` (its address and how many
 * members it has) when, and only when, this server keeps the public community. It is not a
 * listing: no signature, no slot of anyone's 4, no staff hiding.
 */

let comSala: ServidorDeTeste
let semSala: ServidorDeTeste
beforeAll(async () => {
  comSala = await levantarServidor({ explorar: true, salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
  semSala = await levantarServidor({ explorar: true })
}, 30_000)
afterAll(async () => {
  await comSala?.fechar()
  await semSala?.fechar()
})

async function pagina(servidor: ServidorDeTeste, n: number): Promise<Record<string, unknown>> {
  const r = await servidor.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=${n}` })
  return r.json() as Record<string, unknown>
}

describe("the official community in the Explore index (1.4.13)", () => {
  it("page 1 carries it when the server keeps the public community", async () => {
    const corpo = await pagina(comSala, 1)
    expect(corpo["oficial"]).toEqual({ canal: comSala.sala, membros: 0 })
    // Not a listing: the signed list is untouched.
    expect(corpo["anuncios"]).toEqual([])
    expect(corpo["total"]).toBe(0)
  })

  it("only on page 1", async () => {
    expect((await pagina(comSala, 2))["oficial"]).toBeUndefined()
  })

  it("a server without the public community has no official entry", async () => {
    expect((await pagina(semSala, 1))["oficial"]).toBeUndefined()
  })
})

describe("the official community's icon and the kept page (1.4.18)", () => {
  const ICONE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  const ler = (servidor: ServidorDeTeste, etag?: string) =>
    servidor.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1`, ...(etag ? { headers: { "if-none-match": etag } } : {}) })

  it("a new icon drops the kept page: the next read has it, and the page is still built once per change", async () => {
    const servidor = await levantarServidor({ explorar: true, salaPublica: CONFIG_DA_SALA_PUBLICA_POR_OMISSAO })
    try {
      const sala = servidor.enclave.salaPublica!
      const construida = vi.spyOn(servidor.enclave.store.explorar, "visiveis")
      const antes = await ler(servidor)
      expect((antes.json() as { oficial?: unknown }).oficial).toEqual({ canal: servidor.sala, membros: 0 })
      expect(construida).toHaveBeenCalledTimes(1)

      // The founder publishes a banner with an icon: the state row of the community moves on.
      vi.spyOn(sala, "versaoDoIcone").mockReturnValue(7)
      vi.spyOn(sala, "icone").mockReturnValue(ICONE)
      const depois = await ler(servidor, String(antes.headers["etag"]))
      expect(depois.statusCode).toBe(200)
      expect((depois.json() as { oficial?: unknown }).oficial).toEqual({ canal: servidor.sala, membros: 0, icone: ICONE })
      expect(depois.headers["etag"]).not.toBe(antes.headers["etag"])
      expect(construida).toHaveBeenCalledTimes(2)

      // The same icon: the kept page answers, and a reader that has it gets 304.
      expect((await ler(servidor)).json()).toEqual(depois.json())
      expect((await ler(servidor, String(depois.headers["etag"]))).statusCode).toBe(304)
      expect(construida).toHaveBeenCalledTimes(2)
    } finally {
      await servidor.fechar()
    }
  })

  it("a reader asks every time and gets 304 while nothing changed: no minute in which a browser shows the old page", async () => {
    const um = await ler(comSala)
    expect(um.headers["cache-control"]).toBe("public, no-cache")
    const dois = await ler(comSala, String(um.headers["etag"]))
    expect(dois.statusCode).toBe(304)
    expect(dois.headers["cache-control"]).toBe("public, no-cache")
  })
})
