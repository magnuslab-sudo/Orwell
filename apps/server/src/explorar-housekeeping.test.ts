import { createHash } from "node:crypto"
import { assinarPedido } from "@enclave/client-core"
import { ROTAS_DO_EXPLORAR, assinarAnuncio, lerLigacao, moradaDeSala, toBase64, type CorpoDoAnuncio, type Identity } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { ESCRITAS_DO_EXPLORAR_POR_HORA_POR_IP } from "./explorar.js"

/**
 * Explore keeps its own house: an icon nobody lists any more leaves the database,
 * the public page is built once a minute and not on every read, and a request
 * with no valid signature does not spend the publishing cap of an address that
 * many people may share.
 */

const ORIGIN = "https://orwell.example"
let server: ServidorDeTeste | undefined
const open: ContaDeTeste[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  desligarContas(open.splice(0))
  await server?.fechar()
  server = undefined
})

async function community(s: ServidorDeTeste, owner: ContaDeTeste): Promise<{ channel: string; link: string }> {
  const channel = moradaDeSala(s.casa)
  await owner.session.createSpace(channel, [], "Coffee")
  await ate(() => owner.session.founderOf(channel) === owner.address, "founded")
  const link = await owner.session.inviteLinks().create(channel, { origin: ORIGIN, validadeMs: 30 * 86_400_000 })
  return { channel, link }
}

function listing(s: ServidorDeTeste, author: Identity, channel: string, link: string, extra: Partial<CorpoDoAnuncio> = {}): CorpoDoAnuncio {
  const read = lerLigacao(link)!
  const token = s.enclave.store.ligacoes.viva(channel, read.linkId)!
  return { v: 1, canal: channel, nome: "Coffee", descricao: "About coffee", convite: { segredo: toBase64(read.segredo), token }, autor: author.address, em: Date.now(), ...extra }
}

async function post(s: ServidorDeTeste, identity: Identity, body: unknown, ip = "198.51.100.10"): Promise<Record<string, unknown>> {
  const reply = await s.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.publicar, payload: assinarPedido(identity, ROTAS_DO_EXPLORAR.publicar as never, body), remoteAddress: ip })
  return reply.json() as Record<string, unknown>
}

/** A PNG by its first bytes, different for each `n`. */
const png = (n: number): Uint8Array => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, n, n, n])
const shaOf = (bytes: Uint8Array): string => toBase64(createHash("sha256").update(bytes).digest())

describe("Explore keeps its own house", { timeout: 120_000 }, () => {
  it("five publishes with five icons leave one icon in the database", async () => {
    const s = (server = await levantarServidor({ explorar: true }))
    const [ana] = await contasDeTeste(s, ["Ana"], { salaComum: false })
    open.push(ana!)
    const { channel, link } = await community(s, ana!)
    const a = ana!.session.identity
    const em = Date.now()
    for (let n = 1; n <= 5; n++) {
      const bytes = png(n)
      const body = listing(s, a, channel, link, { icone: { sha: shaOf(bytes), tipo: "image/png" }, em: em + n })
      expect(await post(s, a, { anuncio: assinarAnuncio(a, body), prova: [], icone: toBase64(bytes) }), `publish ${n}`).toEqual({ ok: true })
    }
    const db = new DatabaseSync(s.baseDeDados, { readOnly: true })
    const rows = db.prepare("SELECT sha FROM explorar_icones").all() as { sha: string }[]
    db.close()
    expect(rows.map((row) => row.sha)).toEqual([shaOf(png(5))])
    // The icon in use is still served.
    expect((await s.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.icone}/${shaOf(png(5))}` })).statusCode).toBe(200)
  })

  it("an icon two listings share stays while one of them still uses it", async () => {
    const s = (server = await levantarServidor({ explorar: true }))
    const [ana] = await contasDeTeste(s, ["Ana"], { salaComum: false })
    open.push(ana!)
    const first = await community(s, ana!)
    const second = await community(s, ana!)
    const a = ana!.session.identity
    const shared = png(9)
    const em = Date.now()
    for (const [i, c] of [first, second].entries()) {
      const body = listing(s, a, c.channel, c.link, { icone: { sha: shaOf(shared), tipo: "image/png" }, em: em + i })
      expect(await post(s, a, { anuncio: assinarAnuncio(a, body), prova: [], icone: toBase64(shared) })).toEqual({ ok: true })
    }
    // The first community changes its icon: the shared one is still the second's.
    const other = png(8)
    const body = listing(s, a, first.channel, first.link, { icone: { sha: shaOf(other), tipo: "image/png" }, em: em + 10 })
    expect(await post(s, a, { anuncio: assinarAnuncio(a, body), prova: [], icone: toBase64(other) })).toEqual({ ok: true })
    expect((await s.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.icone}/${shaOf(shared)}` })).statusCode).toBe(200)
  })

  it("requests with no valid signature do not spend the publishing cap of their address", async () => {
    const s = (server = await levantarServidor({ explorar: true }))
    const [ana] = await contasDeTeste(s, ["Ana"], { salaComum: false })
    open.push(ana!)
    const { channel, link } = await community(s, ana!)
    const a = ana!.session.identity
    for (let i = 0; i < ESCRITAS_DO_EXPLORAR_POR_HORA_POR_IP + 5; i++) {
      const reply = await s.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.publicar, payload: { not: "signed", i }, remoteAddress: "198.51.100.44" })
      expect(reply.json()).toEqual({ ok: false, code: "explorar-assinatura" })
    }
    expect(await post(s, a, { anuncio: assinarAnuncio(a, listing(s, a, channel, link)), prova: [] }, "198.51.100.44")).toEqual({ ok: true })
  })

  it("the public page is built once for the reads of one minute, and again after a publish", async () => {
    const s = (server = await levantarServidor({ explorar: true }))
    const [ana] = await contasDeTeste(s, ["Ana"], { salaComum: false })
    open.push(ana!)
    const { channel, link } = await community(s, ana!)
    const a = ana!.session.identity
    expect(await post(s, a, { anuncio: assinarAnuncio(a, listing(s, a, channel, link)), prova: [] })).toEqual({ ok: true })
    const built = vi.spyOn(s.enclave.store.explorar, "visiveis")
    const read = () => s.enclave!.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1` })
    const one = await read()
    const two = await read()
    expect(one.statusCode).toBe(200)
    expect(two.json()).toEqual(one.json())
    expect(two.headers["etag"]).toBe(one.headers["etag"])
    expect(built).toHaveBeenCalledTimes(1)
    // The conditional read still answers 304 from the kept page.
    expect((await s.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1`, headers: { "if-none-match": String(one.headers["etag"]) } })).statusCode).toBe(304)
    expect(built).toHaveBeenCalledTimes(1)
    // A write through the server shows at once: the kept page is dropped.
    expect(await post(s, a, { anuncio: assinarAnuncio(a, listing(s, a, channel, link, { nome: "Tea", em: Date.now() + 5 })), prova: [] })).toEqual({ ok: true })
    const three = await read()
    expect(built).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(three.json())).toContain("Tea")
  })
})
