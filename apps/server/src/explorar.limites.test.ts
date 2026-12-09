import { assinarPedido } from "@enclave/client-core"
import { ROTAS_DO_EXPLORAR, assinarAnuncio, assinarConvite, lerLigacao, moradaDeSala, toBase64, type CorpoDoAnuncio, type Identity } from "@enclave/protocol"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * Explore on the server, the rules around a listing (1.4.11): which channels can
 * be listed (T23), the rate limits and the server-wide cap (T28), and that
 * nothing of a private community reaches the database or the logs (T30).
 */

const ORIGEM = "https://orwell.example"
let servidor: ServidorDeTeste | undefined
const abertas: ContaDeTeste[] = []
afterEach(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
  servidor = undefined
})

async function pedir(s: ServidorDeTeste, identidade: Identity, rota: string, corpo: unknown): Promise<Record<string, unknown>> {
  const resposta = await s.enclave.app.inject({ method: "POST", url: rota, payload: assinarPedido(identidade, rota as never, corpo) })
  return resposta.json() as Record<string, unknown>
}

/** A community as the app makes it, with its invite link. */
async function comunidade(s: ServidorDeTeste, nome: string, contas: ContaDeTeste[]): Promise<{ canal: string; link: string }> {
  const [dono, ...outros] = contas
  const canal = moradaDeSala(s.casa)
  await dono!.session.createSpace(canal, [], nome)
  await ate(() => dono!.session.founderOf(canal) === dono!.address, "founded")
  for (const outro of outros) {
    await dono!.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  const link = await dono!.session.inviteLinks().create(canal, { origin: ORIGEM, validadeMs: 30 * 86_400_000 })
  return { canal, link }
}

/**
 * A listing body for `canal`. With `deCanal`, the live token of that community
 * is signed again by the author for `canal`, as an altered client would: the
 * listing is coherent, and only the channel rule can refuse it.
 */
function corpo(s: ServidorDeTeste, autor: Identity, canal: string, link: string, deCanal = canal): CorpoDoAnuncio {
  const lida = lerLigacao(link)!
  const viva = s.enclave.store.ligacoes.viva(deCanal, lida.linkId)!
  const { v, linkId, linkPub, por, em, expira, escopo } = viva
  const token = deCanal === canal ? viva : assinarConvite(autor, { v, canal, linkId, linkPub, por, em, expira, escopo })
  return { v: 1, canal, nome: "Café", descricao: "Sobre café", convite: { segredo: toBase64(lida.segredo), token }, autor: autor.address, em: Date.now() }
}

describe("Explore: what can be listed, limits, and privacy", { timeout: 180_000 }, () => {
  it("T23: the common room, a direct or account channel, a channel claimed as not a community, a remote one and an unclaimed one are refused with explorar-canal", async () => {
    const s = (servidor = await levantarServidor({ explorar: true }))
    const contas = await contasDeTeste(s, ["Ana"], { salaComum: false })
    abertas.push(...contas)
    const ana = contas[0]!
    const { canal, link } = await comunidade(s, "Café", [ana])
    const a = ana.session.identity
    const naoComunidade = moradaDeSala(s.casa)
    s.enclave.store.claimChannel(naoComunidade, ana.address, false)
    const recusados: Record<string, string> = {
      "common room": s.sala,
      "account channel": `!self-${ana.address.slice(1, 8)}:${s.casa}`,
      "claimed, not a community (a direct chat or a private-room group)": naoComunidade,
      "another homeserver": `!remota:outro.example`,
      "no claim": moradaDeSala(s.casa),
    }
    for (const [caso, alvo] of Object.entries(recusados)) {
      expect(await pedir(s, a, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(a, corpo(s, a, alvo, link, canal)), prova: [] }), caso).toEqual({ ok: false, code: "explorar-canal" })
    }
    // The real community, the same request: accepted.
    expect(await pedir(s, a, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(a, corpo(s, a, canal, link)), prova: [] })).toEqual({ ok: true })
  })

  it("T28: the 11th write in an hour gets explorar-ritmo with retryAfterMs; the 121st index read in a minute gets 429; the server-wide cap gives explorar-cheio", async () => {
    const s = (servidor = await levantarServidor({ explorar: true, explorarMaximo: 1 }))
    const contas = await contasDeTeste(s, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(...contas)
    const [ana, bruno] = contas
    const primeira = await comunidade(s, "Café", [ana!])
    const segunda = await comunidade(s, "Chá", [bruno!])

    // The cap of the whole server (here 1): the second community does not fit.
    const a = ana!.session.identity
    const b = bruno!.session.identity
    expect(await pedir(s, a, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(a, corpo(s, a, primeira.canal, primeira.link)), prova: [] })).toEqual({ ok: true })
    expect(await pedir(s, b, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(b, corpo(s, b, segunda.canal, segunda.link)), prova: [] })).toEqual({ ok: false, code: "explorar-cheio" })

    // Writes per account: Bruno has spent 1; 9 more pass, the 11th is refused with the wait.
    for (let i = 0; i < 9; i++) expect(await pedir(s, b, ROTAS_DO_EXPLORAR.retirar, { canal: segunda.canal }), `write ${i + 2}`).toEqual({ ok: true })
    expect(await pedir(s, b, ROTAS_DO_EXPLORAR.retirar, { canal: segunda.canal })).toEqual({ ok: false, code: "explorar-ritmo", retryAfterMs: 3_600_000 })

    // Index reads per address: 120 in a minute, then 429 with Retry-After.
    let ultimo = 0
    for (let i = 0; i < 120; i++) ultimo = (await s.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1` })).statusCode
    expect(ultimo).toBe(200)
    const recusada = await s.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1` })
    expect(recusada.statusCode).toBe(429)
    expect(recusada.headers["retry-after"]).toBe("60")
    expect(recusada.json()).toEqual({ ok: false, code: "explorar-ritmo", retryAfterMs: 60_000 })
  })

  it("T30: of three communities, only the listed one's name reaches the server's disk and logs", async () => {
    const escritas: string[] = []
    const [out, err] = [process.stdout.write.bind(process.stdout), process.stderr.write.bind(process.stderr)]
    const apanhar = (original: typeof out) => ((pedaco: unknown, ...resto: unknown[]) => (escritas.push(String(pedaco)), (original as (...x: unknown[]) => boolean)(pedaco, ...resto))) as typeof out
    process.stdout.write = apanhar(out)
    process.stderr.write = apanhar(err)
    try {
      const s = (servidor = await levantarServidor({ explorar: true }))
      const contas = await contasDeTeste(s, ["Ana", "Bruno"], { salaComum: false })
      abertas.push(...contas)
      const ana = contas[0]!
      const listada = await comunidade(s, "ListadaZq9", contas)
      await comunidade(s, "PrivadaUmZq9", contas)
      await comunidade(s, "PrivadaDoisZq9", contas)
      const a = ana.session.identity
      const anuncio = assinarAnuncio(a, { ...corpo(s, a, listada.canal, listada.link), nome: "ListadaZq9" })
      expect(await pedir(s, a, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [] })).toEqual({ ok: true })
      // The database, its WAL and anything else in the data folder, as bytes.
      const pasta = dirname(s.baseDeDados)
      const ler = (caminho: string): string[] =>
        readdirSync(caminho, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? ler(join(caminho, e.name)) : [readFileSync(join(caminho, e.name)).toString("latin1")]))
      const disco = ler(pasta).join("\n")
      const linhas = escritas.join("\n")
      // The listed name is public by design: it is in the listing (the control that the scan sees text).
      expect(disco.includes("ListadaZq9")).toBe(true)
      for (const nome of ["PrivadaUmZq9", "PrivadaDoisZq9"]) {
        expect(disco.includes(nome), `${nome} on the server's disk`).toBe(false)
        expect(linhas.includes(nome), `${nome} in a log line`).toBe(false)
      }
    } finally {
      process.stdout.write = out
      process.stderr.write = err
    }
  })
})
