import { describe, expect, it } from "vitest"
import {
  abrirEntrada,
  chaveVence,
  eChaveDoCanal,
  kidDaEntrada,
  factNames,
  nomeDoFacto,
  nomeOpaco,
  novaChaveDoCanal,
  selarEntrada,
} from "./cofreDoCanal.js"
import { COFRE_BALDE_BYTES, COFRE_CHAVE_PATTERN } from "./wire.js"
import { Payload } from "./payload.js"

const CANAL = "!lagar:casa.pt"
const ITEM = { s: 7, a: "@ana:casa.pt", p: { t: "channel.meta", room: "avisos", name: "Avisos", category: "" } }

describe("cofre do canal (P-10)", () => {
  it("a key is well formed, and the higher epoch, then the smaller id, wins", () => {
    const a = novaChaveDoCanal(3)
    expect(eChaveDoCanal(a)).toBe(true)
    expect(eChaveDoCanal({ ...a, k: "curta" })).toBe(false)
    expect(chaveVence(a, undefined)).toBe(true)
    expect(chaveVence(novaChaveDoCanal(4), a)).toBe(true)
    expect(chaveVence(novaChaveDoCanal(2), a)).toBe(false)
    const b = { ...novaChaveDoCanal(3) }
    expect(chaveVence(a, b)).toBe(a.kid < b.kid)
    expect(chaveVence(b, a)).toBe(b.kid < a.kid)
  })

  it("names are opaque, stable per key, and differ between keys", () => {
    const a = novaChaveDoCanal(1)
    const nome = nomeOpaco(a, "sala:avisos")
    expect(nome).toMatch(COFRE_CHAVE_PATTERN)
    expect(nomeOpaco(a, "sala:avisos")).toBe(nome)
    expect(nomeOpaco(a, "sala:geral")).not.toBe(nome)
    expect(nomeOpaco(novaChaveDoCanal(1), "sala:avisos")).not.toBe(nome)
  })

  it("one fact, one name; conversation has none", () => {
    expect(nomeDoFacto(ITEM)).toBe("sala:avisos")
    expect(nomeDoFacto({ a: "@ana:casa.pt", p: { t: "profile" } })).toBeNull()
    expect(nomeDoFacto({ a: "@ana:casa.pt", p: { t: "role.assign", subject: "@bruno:casa.pt" } })).toBe("atribuicao:@bruno:casa.pt")
    expect(nomeDoFacto({ a: "@ana:casa.pt", p: { t: "room.created" } })).toBe("fundacao")
    expect(nomeDoFacto({ a: "@ana:casa.pt", p: { t: "message", body: "olá" } })).toBeNull()
  })

  it("an entry is padded to the bucket and opens only with its key, channel and name", () => {
    const k = novaChaveDoCanal(1)
    const nome = nomeOpaco(k, "sala:avisos")
    const selada = selarEntrada(k, CANAL, nome, ITEM)!
    expect(selada.length % COFRE_BALDE_BYTES).toBe(0)
    expect(kidDaEntrada(selada)).toBe(k.kid)
    expect(new TextDecoder().decode(selada)).not.toContain("Avisos")
    expect(abrirEntrada(k, CANAL, nome, selada)).toEqual(ITEM)
    // Another key (an old one, or one made by someone removed): nothing.
    expect(abrirEntrada(novaChaveDoCanal(2), CANAL, nome, selada)).toBeNull()
    // Same key, swapped by the server to another name or channel: nothing.
    expect(abrirEntrada(k, CANAL, nomeOpaco(k, "sala:geral"), selada)).toBeNull()
    expect(abrirEntrada(k, "!outro:casa.pt", nome, selada)).toBeNull()
    // One bit changed: nothing.
    const estragada = selada.slice()
    estragada[estragada.length - 1]! ^= 1
    expect(abrirEntrada(k, CANAL, nome, estragada)).toBeNull()
  })

  it("an item larger than an entry is not sealed", () => {
    const k = novaChaveDoCanal(1)
    const grande = { ...ITEM, p: { ...ITEM.p, topic: "x".repeat(70_000) } }
    expect(selarEntrada(k, CANAL, nomeOpaco(k, "sala:avisos"), grande)).toBeNull()
  })

  it("canal.chave is a payload with a key of the right size only", () => {
    const k = novaChaveDoCanal(5)
    expect(Payload.safeParse({ t: "canal.chave", ...k }).success).toBe(true)
    expect(Payload.safeParse({ t: "canal.chave", ...k, k: "abc" }).success).toBe(false)
  })
})

describe("bans, timeouts and slow mode are facts of their own (1.4.20)", () => {
  it("never share an entry with the assignment or the room they travel in", () => {
    const assign = { a: "@a:t", p: { t: "role.assign", subject: "@b:t", roles: [], assignedAt: 1 } }
    expect(factNames(assign)).toEqual(["atribuicao:@b:t"])
    expect(factNames({ ...assign, p: { ...assign.p, ban: { banned: true, at: 1 } } })).toEqual(["ban:@b:t"])
    expect(factNames({ ...assign, p: { ...assign.p, mute: { until: 2, at: 1 } } })).toEqual(["mute:@b:t"])
    const room = { a: "@a:t", p: { t: "channel.meta", room: "geral", name: "Geral", updatedAt: 1 } }
    expect(factNames(room)).toEqual(["sala:geral"])
    expect(factNames({ ...room, p: { ...room.p, slow: 30 } })).toEqual(["sala:geral", "slow:geral"])
    expect(factNames({ a: "@a:t", p: { t: "message" } })).toEqual([])
  })
})
