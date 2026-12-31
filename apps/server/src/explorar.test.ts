import { assinarPedido } from "@enclave/client-core"
import {
  AnuncioNoIndice,
  CAPACIDADE_EXPLORAR,
  PROTOCOL_VERSION,
  ROTAS_DO_EXPLORAR,
  assinarAnuncio,
  lerLigacao,
  moradaDeSala,
  toBase64,
  verificarProvaDeCargo,
  type CorpoDoAnuncio,
  type EloDeCargo,
  type Identity,
} from "@enclave/protocol"
import { sha256 } from "@noble/hashes/sha2.js"
import { join } from "node:path"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ate, contasDeTeste, desligarContas, levantarServidor, type ContaDeTeste, type ServidorDeTeste } from "../testes/cliente-de-teste.js"

/**
 * Explore on the server (1.4.9, slices 2 and 3; T18-T29). Real sessions make the community
 * and the invite link; raw signed requests do the publishing, as an altered client would.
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

const ORIGEM = "https://orwell.example"
// A valid 1x1 PNG.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"))

async function pedir(identidade: Identity, rota: string, corpo: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const resposta = await servidor.enclave.app.inject({ method: "POST", url: rota, payload: assinarPedido(identidade, rota as never, corpo) })
  return { status: resposta.statusCode, json: resposta.json() as Record<string, unknown> }
}

async function indice(): Promise<{ total: number; anuncios: AnuncioNoIndice[]; etag?: string; cache?: string }> {
  const r = await servidor.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1` })
  const json = r.json() as { total: number; anuncios: AnuncioNoIndice[] }
  return { ...json, etag: r.headers["etag"] as string | undefined, cache: r.headers["cache-control"] as string | undefined }
}

async function comunidade(nomes = ["Ana", "Bruno"]): Promise<{ contas: ContaDeTeste[]; canal: string; link: string }> {
  const contas = await contasDeTeste(servidor, nomes, { salaComum: false })
  abertas.push(...contas)
  const canal = await comunidadeDe(contas[0]!, contas.slice(1))
  const link = await contas[0]!.session.inviteLinks().create(canal, { origin: ORIGEM, validadeMs: 30 * 86_400_000 })
  return { contas, canal, link }
}

/** A community as the app makes it (`createSpace` claims it as a community), with the others seated. */
async function comunidadeDe(dono: ContaDeTeste, outros: ContaDeTeste[]): Promise<string> {
  const canal = moradaDeSala(servidor.casa)
  await dono.session.createSpace(canal, [], "Café")
  await ate(() => dono.session.founderOf(canal) === dono.address, "founded")
  for (const outro of outros) {
    await dono.session.seat(canal, outro.address)
    await ate(() => outro.session.channels.includes(canal), `${outro.nome} seated`, 30_000)
  }
  return canal
}

async function capacidadesDe(alvo: ServidorDeTeste): Promise<string[]> {
  const socket = new (await import("ws")).WebSocket(alvo.url)
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve())
    socket.once("error", reject)
  })
  const resposta = new Promise<string[]>((resolve) => socket.once("message", (data) => resolve((JSON.parse(String(data)) as { capabilities?: string[] }).capabilities ?? [])))
  socket.send(JSON.stringify({ t: "hello", version: PROTOCOL_VERSION }))
  const caps = await resposta
  socket.close()
  return caps
}

function corpo(autor: Identity, canal: string, link: string, extra: Partial<CorpoDoAnuncio> = {}): CorpoDoAnuncio {
  const lida = lerLigacao(link)!
  const token = servidor.enclave.store.ligacoes.viva(canal, lida.linkId)!
  return { v: 1, canal, nome: "Café", descricao: "Sobre café", convite: { segredo: toBase64(lida.segredo), token }, autor: autor.address, em: Date.now(), ...extra }
}

function provaDe(admin: ContaDeTeste, fundador: Identity, canal: string): EloDeCargo[] {
  const c = admin.vault.contents
  const carimbo = c.channelMemberRolesAt?.[canal]?.[admin.address]!
  return [
    {
      por: carimbo.por!,
      ck: toBase64(fundador.signingPublicKey),
      cert: toBase64(fundador.credential.signature),
      payload: { t: "role.assign", subject: admin.address, roles: [...c.channelMemberRoles[canal]![admin.address]!], assignedAt: carimbo.at, autoria: carimbo.autoria },
    },
  ]
}

describe("Explore on the server", { timeout: 120_000 }, () => {
  it("T18, T29: the founder publishes; the index returns the exact signed text, with cache headers and no extra field", async () => {
    const { contas, canal, link } = await comunidade()
    const ana = contas[0]!.session.identity
    const anuncio = assinarAnuncio(ana, corpo(ana, canal, link))
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [] })).json).toEqual({ ok: true })
    const lido = await indice()
    const meu = lido.anuncios.find((a) => a.anuncio.corpo === anuncio.corpo)
    expect(meu?.anuncio).toEqual(anuncio)
    expect(meu?.fundador).toBe(ana.address)
    expect(meu?.membros).toBe(2)
    expect(Object.keys(meu!).sort()).toEqual(["anuncio", "fundador", "membros", "novos7d", "prova", "publicadoEm"])
    expect(lido.cache).toBe("public, no-cache")
    expect(lido.etag).toBeDefined()
    const deNovo = await servidor.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1`, headers: { "if-none-match": lido.etag! } })
    expect(deNovo.statusCode).toBe(304)
  })

  it("T19: the capability is announced in hello.ok; a server with the feature off answers explorar-off and announces nothing", async () => {
    const ligado = await capacidadesDe(servidor)
    expect(ligado).toContain(CAPACIDADE_EXPLORAR)
    const desligado = await levantarServidor()
    try {
      expect(await capacidadesDe(desligado)).not.toContain(CAPACIDADE_EXPLORAR)
      const id = (await contasDeTeste(desligado, ["Off"], { salaComum: false }))[0]!
      abertas.push(id)
      const r = await desligado.enclave.app.inject({ method: "POST", url: ROTAS_DO_EXPLORAR.publicar, payload: assinarPedido(id.session.identity, ROTAS_DO_EXPLORAR.publicar as never, {}) })
      expect(r.json()).toMatchObject({ ok: false, code: "explorar-off" })
      const g = await desligado.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.indice}?pagina=1` })
      expect(g.json()).toMatchObject({ ok: false, code: "explorar-off" })
    } finally {
      desligarContas(abertas.splice(0))
      await desligado.fechar()
    }
  })

  it("T20: an admin with a valid proof publishes; a seated member without proof does not; an outsider is not seated", async () => {
    const { contas, canal, link } = await comunidade(["Ana", "Bruno", "Carla"])
    const [ana, bruno, carla] = contas
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => (bruno!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Bruno is admin", 30_000)
    const b = bruno!.session.identity
    // The app of the one who lists makes a link of its own for the listing.
    const own = await bruno!.session.inviteLinks().create(canal, { origin: ORIGEM })
    const anuncio = assinarAnuncio(b, corpo(b, canal, own))
    expect((await pedir(b, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [] })).json).toMatchObject({ ok: false, code: "explorar-sem-poder" })
    expect((await pedir(b, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: provaDe(bruno!, ana!.session.identity, canal) })).json).toEqual({ ok: true })
    // R1-52: the public page names the one who listed it, not the founder; apps in use still accept it.
    const item = (await indice()).anuncios.find((a) => a.anuncio.corpo === anuncio.corpo)!
    expect(JSON.stringify(item)).not.toContain(ana!.address)
    expect(item).toMatchObject({ fundador: b.address, prova: [] })
    expect(verificarProvaDeCargo(canal, item.fundador, b.address, item.prova)).toBe(true)
    // R1-13: a link of the proof with padding is refused.
    const padded = provaDe(bruno!, ana!.session.identity, canal).map((link) => ({ ...link, payload: { ...link.payload, padding: "x".repeat(100_000) } }))
    const newer = assinarAnuncio(b, corpo(b, canal, link, { em: Date.now() + 3 }))
    expect((await pedir(b, ROTAS_DO_EXPLORAR.publicar, { anuncio: newer, prova: padded })).json).toMatchObject({ ok: false, code: "explorar-grande" })
    const c = carla!.session.identity
    const deCarla = assinarAnuncio(c, corpo(c, canal, link, { em: Date.now() + 5 }))
    expect((await pedir(c, ROTAS_DO_EXPLORAR.publicar, { anuncio: deCarla, prova: provaDe(bruno!, ana!.session.identity, canal) })).json).toMatchObject({ ok: false, code: "explorar-sem-poder" })
    const [fora] = await contasDeTeste(servidor, ["Fora"], { salaComum: false })
    abertas.push(fora!)
    const f = fora!.session.identity
    expect((await pedir(f, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(f, corpo(f, canal, link)), prova: [] })).json).toMatchObject({ ok: false, code: "explorar-sem-lugar" })
  })

  it("T21: a request signed by B carrying A's listing is refused", async () => {
    const { contas, canal, link } = await comunidade()
    const [ana, bruno] = contas
    const anuncio = assinarAnuncio(ana!.session.identity, corpo(ana!.session.identity, canal, link))
    expect((await pedir(bruno!.session.identity, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [] })).json).toMatchObject({ ok: false, code: "explorar-assinatura" })
  })

  it("T22: the cap of 4 per account, hidden or not; withdraw frees a slot", async () => {
    const [dona] = await contasDeTeste(servidor, ["Dona"], { salaComum: false })
    abertas.push(dona!)
    const id = dona!.session.identity
    const canais: string[] = []
    for (let i = 0; i < 5; i++) {
      const [outro] = await contasDeTeste(servidor, [`M${i}`], { salaComum: false })
      abertas.push(outro!)
      const canal = await comunidadeDe(dona!, [outro!])
      const link = await dona!.session.inviteLinks().create(canal, { origin: ORIGEM })
      const r = await pedir(id, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(id, corpo(id, canal, link)), prova: [] })
      if (i < 4) expect(r.json).toEqual({ ok: true })
      else expect(r.json).toMatchObject({ ok: false, code: "explorar-limite" })
      canais.push(canal)
    }
    servidor.enclave.store.explorar.mudarEstado(canais[0]!, "escondido", "test")
    const quinto = canais[4]!
    const linkDoQuinto = dona!.session.inviteLinks().linksOf(quinto)[0]!
    void linkDoQuinto
    expect((await pedir(id, ROTAS_DO_EXPLORAR.retirar, { canal: canais[1] })).json).toEqual({ ok: true })
    const link5 = await dona!.session.inviteLinks().create(quinto, { origin: ORIGEM })
    expect((await pedir(id, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(id, corpo(id, quinto, link5)), prova: [] })).json).toEqual({ ok: true })
  })

  it("T26: an older listing is refused", async () => {
    const { contas, canal, link } = await comunidade()
    const ana = contas[0]!.session.identity
    const novo = assinarAnuncio(ana, corpo(ana, canal, link, { em: Date.now() + 1_000 }))
    const velho = assinarAnuncio(ana, corpo(ana, canal, link, { em: Date.now() - 1_000 }))
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio: novo, prova: [] })).json).toEqual({ ok: true })
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio: velho, prova: [] })).json).toMatchObject({ ok: false, code: "explorar-antigo" })
  })

  it("T27: the icon is stored and served with its type, nosniff and an immutable cache; wrong bytes refused", async () => {
    const { contas, canal, link } = await comunidade()
    const ana = contas[0]!.session.identity
    const sha = toBase64(sha256(PNG))
    const anuncio = assinarAnuncio(ana, corpo(ana, canal, link, { icone: { sha, tipo: "image/png" } }))
    const html = new TextEncoder().encode("<html>")
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [], icone: toBase64(html) })).json).toMatchObject({ ok: false })
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [], icone: toBase64(PNG) })).json).toEqual({ ok: true })
    const r = await servidor.enclave.app.inject({ method: "GET", url: `${ROTAS_DO_EXPLORAR.icone}/${sha}` })
    expect(r.statusCode).toBe(200)
    expect(r.headers["content-type"]).toBe("image/png")
    expect(r.headers["x-content-type-options"]).toBe("nosniff")
    expect(r.headers["cache-control"]).toBe("public, max-age=31536000, immutable")
  })

  it("T24, T29: withdraw by the founder removes the row; a hidden listing never appears", async () => {
    const { contas, canal, link } = await comunidade()
    const ana = contas[0]!.session.identity
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(ana, corpo(ana, canal, link)), prova: [] })).json).toEqual({ ok: true })
    servidor.enclave.store.explorar.mudarEstado(canal, "escondido", "test")
    expect((await indice()).anuncios.some((a) => a.anuncio.corpo.includes(canal))).toBe(false)
    servidor.enclave.store.explorar.mudarEstado(canal, "visivel", null)
    expect((await indice()).anuncios.some((a) => a.anuncio.corpo.includes(canal))).toBe(true)
    // A plain member cannot withdraw.
    expect((await pedir(contas[1]!.session.identity, ROTAS_DO_EXPLORAR.retirar, { canal })).json).toMatchObject({ ok: false })
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.retirar, { canal })).json).toEqual({ ok: true })
    expect((await indice()).anuncios.some((a) => a.anuncio.corpo.includes(canal))).toBe(false)
  })

  it("T25: a valid contest hides the listing; an older one changes nothing; a re-sign shows it again with the same first date; 7 days later it is gone", async () => {
    const { contas, canal, link } = await comunidade(["Ana", "Bruno", "Carla"])
    const [ana, bruno, carla] = contas
    await ana!.session.assignRoles(canal, bruno!.address, ["admin"])
    await ate(() => (bruno!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Bruno is admin", 30_000)
    const b = bruno!.session.identity
    const prova = provaDe(bruno!, ana!.session.identity, canal)
    expect((await pedir(b, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(b, corpo(b, canal, link)), prova })).json).toEqual({ ok: true })
    const primeiro = servidor.enclave.store.explorar.anuncioDe(canal)!.publicado_em

    // Older than the proof: nothing.
    const velha = { ...prova[0]!, payload: { ...prova[0]!.payload, roles: [], assignedAt: 1 } }
    expect((await pedir(carla!.session.identity, ROTAS_DO_EXPLORAR.contestar, { canal, contestacao: velha })).json).toEqual({ ok: true })
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.estado).toBe("visivel")

    // Carla has the promotion first: "she does not see him as admin" is also true before it arrives.
    await ate(() => (carla!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Carla sees the promotion", 30_000)
    // The founder removes the role; Carla's app sends the newer signed role.assign.
    await ana!.session.assignRoles(canal, bruno!.address, [])
    await ate(() => !(carla!.vault.contents.channelMemberRoles[canal]?.[bruno!.address] ?? []).includes("admin"), "Carla sees the demotion", 30_000)
    const c = carla!.vault.contents
    const carimbo = c.channelMemberRolesAt![canal]![bruno!.address]!
    const contestacao = { ...prova[0]!, payload: { t: "role.assign", subject: bruno!.address, roles: [...(c.channelMemberRoles[canal]![bruno!.address] ?? [])], assignedAt: carimbo.at, autoria: carimbo.autoria } }
    expect((await pedir(carla!.session.identity, ROTAS_DO_EXPLORAR.contestar, { canal, contestacao })).json).toEqual({ ok: true })
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.estado).toBe("contestado")
    expect((await indice()).anuncios.some((a) => a.anuncio.corpo.includes(canal))).toBe(false)

    // R1-14: 8 days later the row of the listing is gone, and the old proof is still beaten.
    const housekeeping = servidor.enclave.store.explorar
    const saved = housekeeping.anuncioDe(canal)!
    housekeeping.arrumar(Date.now() + 8 * 86_400_000, () => false, () => 1)
    expect(housekeeping.anuncioDe(canal)).toBeUndefined()
    const again = assinarAnuncio(b, corpo(b, canal, link, { em: Date.now() + 5 }))
    expect((await pedir(b, ROTAS_DO_EXPLORAR.publicar, { anuncio: again, prova })).json).toMatchObject({ ok: false, code: "explorar-sem-poder" })
    expect((await pedir(b, ROTAS_DO_EXPLORAR.retirar, { canal, prova })).json).toEqual({ ok: true })
    housekeeping.guardar({ channel: canal, signer: saved.signer, anuncio: saved.anuncio, prova: saved.prova, em: saved.em }, primeiro)
    // Nor may it withdraw what somebody else listed.
    housekeeping.mudarEstado(canal, "contestado", null)
    expect((await pedir(b, ROTAS_DO_EXPLORAR.retirar, { canal, prova })).json).toMatchObject({ ok: false, code: "explorar-sem-poder" })

    // The founder signs it again: visible, same first publication.
    const a = ana!.session.identity
    expect((await pedir(a, ROTAS_DO_EXPLORAR.publicar, { anuncio: assinarAnuncio(a, corpo(a, canal, link, { em: Date.now() + 10 })), prova: [] })).json).toEqual({ ok: true })
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.estado).toBe("visivel")
    expect(servidor.enclave.store.explorar.anuncioDe(canal)!.publicado_em).toBe(primeiro)

    // Contested and left alone for 7 days: deleted by the housekeeping.
    servidor.enclave.store.explorar.mudarEstado(canal, "contestado", null, Date.now() - 8 * 86_400_000)
    servidor.enclave.store.explorar.arrumar(Date.now(), () => false, () => 1)
    expect(servidor.enclave.store.explorar.anuncioDe(canal)).toBeUndefined()
  })

  it("T16: the tables are made on a database that has none, and opening twice changes nothing", async () => {
    const { DatabaseSync } = await import("node:sqlite")
    const { AnunciosDoExplorar } = await import("./explorar.js")
    const db = new DatabaseSync(":memory:")
    db.exec("CREATE TABLE velha (x INTEGER); INSERT INTO velha VALUES (7);")
    new AnunciosDoExplorar(db)
    new AnunciosDoExplorar(db)
    const tabelas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name)
    expect(tabelas).toEqual(expect.arrayContaining(["explorar_anuncios", "explorar_bloqueios", "explorar_contagens", "explorar_icones", "velha"]))
    expect((db.prepare("SELECT x FROM velha").get() as { x: number }).x).toBe(7)
    // R1-13, R1-14: an orphan icon goes, and a contest an older server left in the row is kept apart from it.
    const chave = "A".repeat(43)
    const contest = { por: "@ana:x", ck: chave, cert: "A".repeat(86), payload: { t: "role.assign", subject: "@rui:x", roles: [], assignedAt: 5 } }
    db.prepare("INSERT INTO explorar_anuncios VALUES ('!c:x', '@rui:x', '{}', '[]', 1, 1, 'contestado', 1, ?)").run(JSON.stringify(contest))
    db.prepare("INSERT INTO explorar_icones VALUES (?, 'image/png', x'00')").run(chave)
    const opened = new AnunciosDoExplorar(db)
    opened.arrumar(Date.now(), () => false, () => 1)
    expect(opened.anuncioDe("!c:x")).toBeUndefined()
    expect(opened.contestsAgainst("!c:x", [contest])).toEqual([contest])
    expect(opened.icone(chave)).toBeUndefined()
  })

  it("T33: a report of a listing is stored with the listing's text, verified by its hash; a wrong hash is not verified", async () => {
    const { contas, canal, link } = await comunidade()
    const ana = contas[0]!.session.identity
    const anuncio = assinarAnuncio(ana, corpo(ana, canal, link))
    expect((await pedir(ana, ROTAS_DO_EXPLORAR.publicar, { anuncio, prova: [] })).json).toEqual({ ok: true })
    const resumo = toBase64(sha256(new TextEncoder().encode(anuncio.corpo)))
    const denunciante = contas[1]!.session.identity
    const denuncia = (r: string) => ({ v: 1, motivo: 2, nota: "", boaFe: true, canal, denunciado: ana.address, alvo: { tipo: "anuncio", resumo: r, em: 1 }, itens: [], denunciada: -1, versao: "1.4.9", fundador: null, copia: null })
    expect((await pedir(denunciante, "/_enclave/denuncia", denuncia(resumo))).status).toBe(200)
    expect((await pedir(denunciante, "/_enclave/denuncia", denuncia("b".repeat(43)))).status).toBe(200)
    const { readdirSync, readFileSync } = await import("node:fs")
    const pasta = join(servidor.baseDeDados, "..", "denuncias")
    const guardadas = readdirSync(pasta).filter((f) => f.endsWith(".json") && f !== "fila.json").map((f) => JSON.parse(readFileSync(join(pasta, f), "utf8")) as { anuncio?: string; verificacao: { geral: string }; corpo: { alvo: { resumo?: string } } })
    const boa = guardadas.find((d) => d.corpo.alvo.resumo === resumo)!
    expect(boa.verificacao.geral).toBe("verificada")
    expect(JSON.parse(boa.anuncio!)).toEqual(anuncio)
    expect(guardadas.find((d) => d.corpo.alvo.resumo === "b".repeat(43))!.verificacao.geral).toBe("nao-verificada")
  })
})
