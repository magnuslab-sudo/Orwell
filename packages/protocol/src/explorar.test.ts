import { describe, expect, it } from "vitest"
import { assinarAutoria } from "./autoria.js"
import { toBase64 } from "./canonical.js"
import {
  EXPLORAR_DESCRICAO_MAX,
  assinarAnuncio,
  corpoDoAnuncio,
  ordenarAnuncios,
  procurarAnuncios,
  provaMaisRecente,
  verificarAnuncio,
  verificarProvaDeCargo,
  type CorpoDoAnuncio,
  type EloDeCargo,
} from "./explorar.js"
import { generateIdentity, signWithDevice, type Identity } from "./identity.js"
import { parseServerName } from "./ids.js"
import { assinarConvite, chavesDaLigacao, novoSegredo } from "./ligacaoDeConvite.js"

const HOME = parseServerName("enclave.test")
const CANAL = "!com:enclave.test"
const AGORA = 1_765_000_000_000

function corpo(autor: Identity, extra: Partial<CorpoDoAnuncio> = {}): CorpoDoAnuncio {
  const segredo = novoSegredo()
  const chaves = chavesDaLigacao(segredo)
  const token = assinarConvite(autor, {
    v: 1,
    canal: CANAL,
    linkId: chaves.linkId,
    linkPub: toBase64(chaves.linkPub),
    por: autor.address,
    em: AGORA,
    expira: AGORA + 86_400_000 * 30,
    escopo: "comunidade",
  })
  return { v: 1, canal: CANAL, nome: "Café do Bairro", descricao: "Conversas sobre café", convite: { segredo: toBase64(segredo), token }, autor: autor.address, em: AGORA, ...extra }
}

/** A `role.assign` as the core writes it: signed by the assigner's device (`autoria`). */
function elo(por: Identity, sujeito: string, roles: string[], assignedAt: number, canal = CANAL): EloDeCargo {
  const payload: Record<string, unknown> = { t: "role.assign", subject: sujeito, roles, assignedAt }
  payload["autoria"] = assinarAutoria({
    canal,
    autor: por.address,
    payload,
    aparelho: por.deviceSigningPublicKey,
    assinar: (m) => signWithDevice(por, m),
  })
  return { por: por.address, ck: toBase64(por.signingPublicKey), cert: toBase64(por.credential.signature), payload }
}

describe("signed listing (T01-T03)", () => {
  it("T01: a signed listing verifies and gives back its body; bounds hold", async () => {
    const ana = generateIdentity(HOME)
    const anuncio = assinarAnuncio(ana, corpo(ana))
    const lido = await verificarAnuncio(anuncio)
    expect(lido.ok).toBe(true)
    if (lido.ok) expect(lido.corpo.nome).toBe("Café do Bairro")
    expect(() => assinarAnuncio(ana, corpo(ana, { descricao: "x".repeat(EXPLORAR_DESCRICAO_MAX + 1) }))).toThrow()
    expect(() => assinarAnuncio(ana, corpo(ana, { nome: "" }))).toThrow()
  })

  it("T02: one changed field makes it fail", async () => {
    const ana = generateIdentity(HOME)
    const anuncio = assinarAnuncio(ana, corpo(ana))
    const original = corpoDoAnuncio(anuncio)!
    const mudancas: Partial<CorpoDoAnuncio>[] = [
      { nome: "Outro" },
      { descricao: "outra" },
      { em: AGORA + 1 },
      { icone: { sha: "a".repeat(43), tipo: "image/png" } },
      { convite: { ...original.convite, segredo: toBase64(novoSegredo()) } },
    ]
    for (const mudanca of mudancas) {
      const mudado = { ...anuncio, corpo: JSON.stringify({ ...original, ...mudanca }) }
      expect((await verificarAnuncio(mudado)).ok, JSON.stringify(mudanca)).toBe(false)
    }
  })

  it("T03: another account's device, a broken chain, an author that is not the signer, a link of another channel: all fail", async () => {
    const ana = generateIdentity(HOME)
    const bruno = generateIdentity(HOME)
    expect(() => assinarAnuncio(bruno, corpo(ana))).toThrow()
    const anuncio = assinarAnuncio(ana, corpo(ana))
    expect((await verificarAnuncio({ ...anuncio, ck: toBase64(bruno.signingPublicKey) })).ok).toBe(false)
    expect((await verificarAnuncio({ ...anuncio, cert: toBase64(bruno.credential.signature) })).ok).toBe(false)
    const outroCanal = corpo(ana)
    const token = assinarConvite(ana, { ...outroCanal.convite.token, canal: "!outro:enclave.test" })
    expect(() => assinarAnuncio(ana, { ...outroCanal, convite: { ...outroCanal.convite, token } })).toThrow()
    // A secret that does not open the token's link.
    expect(() => assinarAnuncio(ana, { ...outroCanal, convite: { ...outroCanal.convite, segredo: toBase64(novoSegredo()) } })).toThrow()
  })
})

describe("role proof (T04-T07)", () => {
  const fundador = generateIdentity(HOME)
  const admin = generateIdentity(HOME)
  const admin2 = generateIdentity(HOME)
  const membro = generateIdentity(HOME)

  it("T04: founder needs none; 1 and 2 links pass; 4 links fail", () => {
    expect(verificarProvaDeCargo(CANAL, fundador.address, fundador.address, [])).toBe(true)
    expect(verificarProvaDeCargo(CANAL, fundador.address, admin.address, [elo(fundador, admin.address, ["admin"], 10)])).toBe(true)
    const dois = [elo(fundador, admin.address, ["admin"], 10), elo(admin, admin2.address, ["admin", "mod"], 11)]
    expect(verificarProvaDeCargo(CANAL, fundador.address, admin2.address, dois)).toBe(true)
    const quatro = [...dois, elo(admin2, membro.address, ["admin"], 12), elo(membro, admin.address, ["admin"], 13)]
    expect(verificarProvaDeCargo(CANAL, fundador.address, admin.address, quatro)).toBe(false)
    // Founder with a proof, or a non-founder without one.
    expect(verificarProvaDeCargo(CANAL, fundador.address, admin.address, [])).toBe(false)
  })

  it("T05: refused links", () => {
    const caso = (prova: EloDeCargo[], autor = admin.address) => verificarProvaDeCargo(CANAL, fundador.address, autor, prova)
    expect(caso([elo(membro, admin.address, ["admin"], 10)])).toBe(false) // not written by the founder
    expect(caso([elo(fundador, admin.address, ["mod"], 10)])).toBe(false) // no admin
    expect(caso([elo(fundador, admin.address, ["admin"], 10, "!outro:enclave.test")])).toBe(false) // another channel
    expect(caso([elo(fundador, admin.address, ["admin"], 0)])).toBe(false) // ban-only republication
    const semAutoria = elo(fundador, admin.address, ["admin"], 10)
    delete semAutoria.payload["autoria"]
    expect(caso([semAutoria])).toBe(false)
    expect(caso([elo(fundador, admin.address, ["Admin"], 10)])).toBe(false) // a custom role named like it
    expect(caso([{ ...elo(fundador, admin.address, ["admin"], 10), ck: toBase64(membro.signingPublicKey) }])).toBe(false) // chain of another account
    expect(caso([elo(fundador, membro.address, ["admin"], 10)])).toBe(false) // proves someone else
  })

  it("T06: contest: a newer role.assign without admin, by the founder or a chain member above, beats the proof", () => {
    const prova = [elo(fundador, admin.address, ["admin"], 10), elo(admin, admin2.address, ["admin"], 11)]
    expect(provaMaisRecente(CANAL, fundador.address, prova, elo(fundador, admin2.address, [], 20))).toBe(true)
    expect(provaMaisRecente(CANAL, fundador.address, prova, elo(admin, admin2.address, ["mod"], 20))).toBe(true)
    expect(provaMaisRecente(CANAL, fundador.address, prova, elo(fundador, admin2.address, [], 5))).toBe(false) // older
    expect(provaMaisRecente(CANAL, fundador.address, prova, elo(membro, admin2.address, [], 20))).toBe(false) // no authority
    expect(provaMaisRecente(CANAL, fundador.address, prova, elo(fundador, admin2.address, ["admin"], 20))).toBe(false) // still admin
    expect(provaMaisRecente(CANAL, fundador.address, prova, elo(fundador, membro.address, [], 20))).toBe(false) // not in the chain
  })

  it("T07: the exact shape the core stores (rebuilt from channelMemberRolesAt) is a valid link", () => {
    // The spike `session.explore-role-proof-spike.rede.test.ts` proves the stored shape verifies on real
    // sessions; this pins the rebuild { t, subject, roles, assignedAt, autoria } in the proof format.
    const guardado = elo(fundador, admin.address, ["admin"], 1_765_000_000_123)
    const reconstruido = { t: "role.assign", subject: admin.address, roles: ["admin"], assignedAt: 1_765_000_000_123, autoria: guardado.payload["autoria"] }
    expect(verificarProvaDeCargo(CANAL, fundador.address, admin.address, [{ ...guardado, payload: reconstruido }])).toBe(true)
  })
})

describe("sort and search (T08)", () => {
  const item = (nome: string, descricao: string, membros: number, novos7d: number, publicadoEm: number) => ({ nome, descricao, membros, novos7d, publicadoEm })
  const lista = [item("Café", "grãos", 10, 5, 3), item("Xadrez", "jogos e café", 300, 1, 1), item("Bicicletas", "", 50, 5, 2)]

  it("sorts by trending (ties by members), new and most members", () => {
    expect(ordenarAnuncios(lista, "tendencias").map((a) => a.nome)).toEqual(["Bicicletas", "Café", "Xadrez"])
    expect(ordenarAnuncios(lista, "novas").map((a) => a.nome)).toEqual(["Café", "Bicicletas", "Xadrez"])
    expect(ordenarAnuncios(lista, "membros").map((a) => a.nome)).toEqual(["Xadrez", "Bicicletas", "Café"])
  })

  it("search folds case and accents, puts name matches first, and an empty query returns all", () => {
    expect(procurarAnuncios(lista, "cafe").map((a) => a.nome)).toEqual(["Café", "Xadrez"])
    expect(procurarAnuncios(lista, "  ")).toHaveLength(3)
    expect(procurarAnuncios(lista, "BICI").map((a) => a.nome)).toEqual(["Bicicletas"])
  })
})
