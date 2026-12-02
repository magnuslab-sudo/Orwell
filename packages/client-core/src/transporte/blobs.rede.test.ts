import { generateIdentity } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../../../../apps/server/testes/cliente-de-teste.js"
import { ClienteDeBlobs, enderecoDoBlob, TECTOS_DO_CLIENTE_DE_BLOBS, type PortaDosBlobs } from "./blobs.js"

/**
 * The blob client against a real server: pieces, a cut in the middle of an
 * upload and of a download (each resumes where it stood), a download that waits
 * for an upload still running, and a store that is off.
 */

let servidor: ServidorDeTeste
let origem: string
const tectos = { ...TECTOS_DO_CLIENTE_DE_BLOBS }
/**
 * How long a reader waits for an upload that stands still. 1.5 s was shorter than
 * the first 64 KiB part takes to land under a full suite's load on this machine: the
 * reader gave up on an upload that was running (release 1.3.44 run). 4 s is still
 * far under production's 60 s, and the second half proves the give-up.
 */
const ESPERA_PARADA_MS = 4_000

beforeAll(async () => {
  servidor = await levantarServidor({ blobs: { ligado: true, tectos: { pedacoMaxBytes: 64 * 1024 } } })
  origem = `http://127.0.0.1:${(servidor.enclave.app.server.address() as { port: number }).port}`
  Object.assign(TECTOS_DO_CLIENTE_DE_BLOBS, { pedacoDeEnvio: 64 * 1024, pedacoDeDescarga: 50 * 1024, esperaMs: 20, passoDaEsperaMs: 50, esperaSemProgressoMs: ESPERA_PARADA_MS })
})

afterAll(async () => {
  Object.assign(TECTOS_DO_CLIENTE_DE_BLOBS, tectos)
  await servidor?.fechar()
})

async function porta(): Promise<{ porta: PortaDosBlobs; cliente: Cliente }> {
  const cliente = await Cliente.ligar(servidor.url, generateIdentity(servidor.casa))
  const p: PortaDosBlobs = {
    ligado: () => true,
    origem: () => origem,
    token: async (canal) => {
      cliente.enviar({ t: "blob.token", ...(canal ? { canal } : {}) })
      const frame = await cliente.proximo()
      return frame.t === "blob.token.ok" ? { token: frame.token, expiraEm: frame.expiraEm } : null
    },
  }
  return { porta: p, cliente }
}

/** A `fetch` that throws on the calls whose numbers are in `cortes` (1-based). */
function comCortes(cortes: number[], contagem: { n: number; metodos: string[] }): typeof fetch {
  return async (url, init) => {
    contagem.n += 1
    contagem.metodos.push(init?.method ?? "GET")
    if (cortes.includes(contagem.n)) throw new TypeError("fetch failed")
    return fetch(url, init)
  }
}

describe("the blob client", () => {
  it("uploads in pieces and downloads by ranges; a cut in each resumes where it stood", async () => {
    const { porta: p, cliente } = await porta()
    const bytes = new Uint8Array(randomBytes(300 * 1024))
    const envio = { n: 0, metodos: [] as string[] }
    // Call 1 is the HEAD; call 3 is the second PUT: it is cut.
    const sha = await new ClienteDeBlobs(p, comCortes([3], envio)).enviar(bytes)
    expect(sha).toBe(enderecoDoBlob(bytes))
    // 5 pieces of 64 KiB, one cut, and one HEAD to learn where to resume.
    expect(envio.metodos.filter((m) => m === "PUT").length).toBe(6)
    expect(envio.metodos.filter((m) => m === "HEAD").length).toBe(2)

    const descarga = { n: 0, metodos: [] as string[] }
    const lido = await new ClienteDeBlobs(p, comCortes([2, 4], descarga)).descarregar(sha as string, bytes.length)
    expect(lido && Buffer.from(lido).equals(Buffer.from(bytes))).toBe(true)
    // 300 KiB in 50 KiB ranges: 6, plus the two cut.
    expect(descarga.n).toBe(8)
    cliente.fechar()
  })

  it("bytes the server already holds are not sent again", async () => {
    const { porta: p, cliente } = await porta()
    const bytes = new Uint8Array(randomBytes(100 * 1024))
    expect(await new ClienteDeBlobs(p).enviar(bytes)).toBe(enderecoDoBlob(bytes))
    const contagem = { n: 0, metodos: [] as string[] }
    expect(await new ClienteDeBlobs(p, comCortes([], contagem)).enviar(bytes)).toBe(enderecoDoBlob(bytes))
    expect(contagem.metodos).toEqual(["HEAD"])
    cliente.fechar()
  })

  it("a download that waits for the upload: reads it when whole, and gives up when it stands still", async () => {
    const { porta: p, cliente } = await porta()
    const bytes = new Uint8Array(randomBytes(200 * 1024))
    const sha = enderecoDoBlob(bytes)
    const leitor = new ClienteDeBlobs(p)
    const lendo = leitor.descarregar(sha, bytes.length, undefined, { esperarPeloEnvio: true })
    await new Promise((r) => setTimeout(r, 200))
    await new ClienteDeBlobs(p).enviar(bytes)
    const lido = await lendo
    expect(lido && Buffer.from(lido).equals(Buffer.from(bytes))).toBe(true)

    const nunca = new Uint8Array(randomBytes(1000))
    const inicio = Date.now()
    expect(await leitor.descarregar(enderecoDoBlob(nunca), nunca.length, undefined, { esperarPeloEnvio: true })).toBeNull()
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(ESPERA_PARADA_MS)
    cliente.fechar()
  })

  it("bytes that do not match the address are not returned", async () => {
    const { porta: p, cliente } = await porta()
    const bytes = new Uint8Array(randomBytes(5000))
    const sha = (await new ClienteDeBlobs(p).enviar(bytes)) as string
    // The right size, read with a wrong length: the hash does not match.
    expect(await new ClienteDeBlobs(p).descarregar(sha, bytes.length - 1)).toBeNull()
    cliente.fechar()
  })

  it("off: every call is null, and nothing goes over HTTP", async () => {
    const contagem = { n: 0, metodos: [] as string[] }
    const desligado = new ClienteDeBlobs({ ligado: () => false, origem: () => origem, token: async () => null }, comCortes([], contagem))
    expect(await desligado.enviar(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(contagem.n).toBe(0)
  })
})
