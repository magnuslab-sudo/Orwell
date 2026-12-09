import { describe, expect, it } from "vitest"
import { generateIdentity } from "./identity.js"
import { parseServerName } from "./ids.js"
import {
  LIGACAO_VALIDADE_MAX_MS,
  abrirCartao,
  assinarConvite,
  assinarProva,
  chavesDaLigacao,
  codificarEntrada,
  estadoDoConvite,
  formatarLigacao,
  lerEntrada,
  lerLigacao,
  novoSegredo,
  selarCartao,
  verificarConvite,
  verificarProva,
  type CorpoDoConvite,
} from "./ligacaoDeConvite.js"
import { toBase64 } from "./canonical.js"

const HOME = parseServerName("enclave.test")
const CANAL = "!abc:enclave.test"
const AGORA = 1_765_000_000_000

function corpo(identidade = generateIdentity(HOME), segredo = novoSegredo(), extra: Partial<CorpoDoConvite> = {}): { corpo: CorpoDoConvite; identidade: ReturnType<typeof generateIdentity>; segredo: Uint8Array } {
  const chaves = chavesDaLigacao(segredo)
  return {
    identidade,
    segredo,
    corpo: {
      v: 1,
      canal: CANAL,
      linkId: chaves.linkId,
      linkPub: toBase64(chaves.linkPub),
      por: identidade.address,
      em: AGORA,
      expira: AGORA + 7 * 86_400_000,
      escopo: "comunidade",
      ...extra,
    },
  }
}

describe("invite link keys and URL (L-T01)", () => {
  it("derives the same keys from the same secret and different keys from another", () => {
    const segredo = novoSegredo()
    const a = chavesDaLigacao(segredo)
    const b = chavesDaLigacao(segredo.slice())
    const c = chavesDaLigacao(novoSegredo())
    expect(a.linkId).toBe(b.linkId)
    expect(toBase64(a.linkPub)).toBe(toBase64(b.linkPub))
    expect(toBase64(a.chaveDoCartao)).toBe(toBase64(b.chaveDoCartao))
    expect(a.linkId).not.toBe(c.linkId)
    expect(a.linkId).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it("keeps the secret in the fragment only, and reads the link back", () => {
    const segredo = novoSegredo()
    const { linkId } = chavesDaLigacao(segredo)
    const url = formatarLigacao("https://orwell.example", CANAL, linkId, segredo)
    const [antes, fragmento] = url.split("#")
    expect(antes).not.toContain(toBase64(segredo))
    expect(fragmento).toContain(toBase64(segredo))
    const lida = lerLigacao(url)
    expect(lida).not.toBeNull()
    expect(lida!.canal).toBe(CANAL)
    expect(lida!.linkId).toBe(linkId)
    expect(toBase64(lida!.segredo)).toBe(toBase64(segredo))
  })

  it("reads a link under the web app's path too (/app/l/...)", () => {
    const segredo = novoSegredo()
    const { linkId } = chavesDaLigacao(segredo)
    expect(lerLigacao(formatarLigacao("https://orwell.example/app", CANAL, linkId, segredo))?.canal).toBe(CANAL)
  })

  it("refuses a link whose secret does not match its id, or with no fragment", () => {
    const segredo = novoSegredo()
    const outro = chavesDaLigacao(novoSegredo()).linkId
    expect(lerLigacao(formatarLigacao("https://orwell.example", CANAL, outro, segredo))).toBeNull()
    expect(lerLigacao(`https://orwell.example/l/${encodeURIComponent(CANAL)}`)).toBeNull()
    expect(lerLigacao("not a url")).toBeNull()
  })
})

describe("signed invite token (L-T02, L-T06)", () => {
  it("a signed token verifies", async () => {
    const { identidade, corpo: c } = corpo()
    const convite = assinarConvite(identidade, c)
    const lido = await verificarConvite(convite, { canal: CANAL })
    expect(lido.ok).toBe(true)
  })

  it("forged tokens fail: changed fields, another channel, a linkId that is not the key's", async () => {
    const { identidade, corpo: c } = corpo()
    const convite = assinarConvite(identidade, c)
    const outra = generateIdentity(HOME)
    const mudancas: Record<string, unknown>[] = [
      { expira: c.expira + 1 },
      { linkPub: toBase64(chavesDaLigacao(novoSegredo()).linkPub) },
      { por: outra.address },
      { em: c.em - 1 },
      { canal: "!outro:enclave.test" },
    ]
    for (const mudanca of mudancas) expect((await verificarConvite({ ...convite, ...mudanca })).ok, JSON.stringify(mudanca)).toBe(false)
    // Signed for one channel, checked for another.
    expect((await verificarConvite(convite, { canal: "!outro:enclave.test" })).ok).toBe(false)
    // A device of another account signing for this address.
    expect(() => assinarConvite(outra, c)).toThrow()
    const comChaveTrocada = { ...convite, ck: toBase64(outra.signingPublicKey), cert: toBase64(outra.credential.signature) }
    expect((await verificarConvite(comChaveTrocada)).ok).toBe(false)
    // A linkId that does not come from linkPub.
    const { identidade: i2, corpo: c2 } = corpo(undefined, undefined, { linkId: chavesDaLigacao(novoSegredo()).linkId })
    expect(() => assinarConvite(i2, c2)).toThrow()
    expect((await verificarConvite({ ...convite, linkId: c2.linkId })).ok).toBe(false)
  })

  it("bounds: unknown version, expiry over 30 days, expiry before creation", async () => {
    const { identidade, corpo: c } = corpo()
    expect(() => assinarConvite(identidade, { ...c, expira: c.em + LIGACAO_VALIDADE_MAX_MS + 1 })).toThrow()
    expect(() => assinarConvite(identidade, { ...c, expira: c.em - 1 })).toThrow()
    const convite = assinarConvite(identidade, c)
    expect((await verificarConvite({ ...convite, v: 2 })).ok).toBe(false)
  })
})

describe("sealed card (L-T03)", () => {
  it("opens only with the same secret, channel, link and epoch: a swapped card fails", () => {
    const segredo = novoSegredo()
    const { linkId } = chavesDaLigacao(segredo)
    const cartao = new TextEncoder().encode("a group info")
    const selado = selarCartao(segredo, { canal: CANAL, linkId, epoch: 7n }, cartao)
    expect(new TextDecoder().decode(abrirCartao(segredo, { canal: CANAL, linkId, epoch: 7n }, selado)!)).toBe("a group info")
    expect(abrirCartao(segredo, { canal: CANAL, linkId, epoch: 6n }, selado)).toBeNull()
    expect(abrirCartao(segredo, { canal: "!outro:enclave.test", linkId, epoch: 7n }, selado)).toBeNull()
    const outro = novoSegredo()
    expect(abrirCartao(outro, { canal: CANAL, linkId: chavesDaLigacao(outro).linkId, epoch: 7n }, selado)).toBeNull()
    const estragado = selado.slice()
    estragado[estragado.length - 1]! ^= 1
    expect(abrirCartao(segredo, { canal: CANAL, linkId, epoch: 7n }, estragado)).toBeNull()
  })
})

describe("join proof (L-T04) and link state (L-T05)", () => {
  it("the proof verifies only for its channel, epoch and joiner key", () => {
    const segredo = novoSegredo()
    const { linkPub } = chavesDaLigacao(segredo)
    const folha = new Uint8Array(32).fill(3)
    const prova = assinarProva(segredo, { canal: CANAL, epoch: 4n, folha })
    expect(verificarProva(linkPub, { canal: CANAL, epoch: 4n, folha }, prova)).toBe(true)
    expect(verificarProva(linkPub, { canal: CANAL, epoch: 5n, folha }, prova)).toBe(false)
    expect(verificarProva(linkPub, { canal: "!x:enclave.test", epoch: 4n, folha }, prova)).toBe(false)
    expect(verificarProva(linkPub, { canal: CANAL, epoch: 4n, folha: new Uint8Array(32).fill(4) }, prova)).toBe(false)
    expect(verificarProva(chavesDaLigacao(novoSegredo()).linkPub, { canal: CANAL, epoch: 4n, folha }, prova)).toBe(false)
  })

  it("the authenticated data round-trips, and garbage reads as null", async () => {
    const { identidade, corpo: c, segredo } = corpo()
    const convite = assinarConvite(identidade, c)
    const prova = assinarProva(segredo, { canal: CANAL, epoch: 1n, folha: new Uint8Array(32) })
    const bytes = codificarEntrada({ v: 1, convite, prova: toBase64(prova) })
    expect(lerEntrada(bytes)).toEqual({ v: 1, convite, prova: toBase64(prova) })
    expect(lerEntrada(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(lerEntrada(new Uint8Array())).toBeNull()
  })

  it("expired, revoked, not yet valid, valid", () => {
    const { identidade, corpo: c } = corpo()
    const convite = assinarConvite(identidade, c)
    expect(estadoDoConvite(convite, { agora: AGORA + 1_000, revogados: new Set() })).toBe("valido")
    expect(estadoDoConvite(convite, { agora: c.expira + 1, revogados: new Set() })).toBe("expirado")
    expect(estadoDoConvite(convite, { agora: AGORA + 1_000, revogados: new Set([c.linkId]) })).toBe("revogado")
    expect(estadoDoConvite(convite, { agora: AGORA - 10 * 60_000, revogados: new Set() })).toBe("futuro")
    // Five minutes of clock slack each way.
    expect(estadoDoConvite(convite, { agora: c.expira + 4 * 60_000, revogados: new Set(), folgaMs: 5 * 60_000 })).toBe("valido")
  })
})
