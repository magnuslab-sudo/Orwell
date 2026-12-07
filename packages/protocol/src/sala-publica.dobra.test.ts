import { describe, expect, it } from "vitest"
import { toBase64 } from "./canonical.js"
import { generateIdentity, type Identity } from "./identity.js"
import { parseServerName } from "./ids.js"
import { assinarNomePublico, verificarNomePublico, NomesSelados } from "./nomes-publicos.js"
import { dobrarEstadoGuardado, eDeCargos, PermissoesDaSalaPublica, type CorpoPublico } from "./sala-publica.js"
import { parseClientFrame, parseServerFrame } from "./wire.js"

const CASA = parseServerName("orwell.test")
const SALA = "!orwell:orwell.test"

let n = 0
function corpo(quem: Identity, p: Record<string, unknown>): CorpoPublico {
  return { v: 1, canal: SALA, autor: quem.address, ap: toBase64(quem.deviceSigningPublicKey), n: ++n, em: 1_800_000_000_000 + n, k: "payload", p }
}

/**
 * The stored state of the public room keeps only the newest event per key (D2
 * of the audit, 1.4.5). Here the founder made Bruno a moderator who may manage
 * roles; Bruno defined a role; then the founder re-assigned Bruno (one more
 * role). In the stored state, the assignment that gives Bruno his power now
 * sits AFTER the role Bruno defined. Folded once in `seq` order, the role was
 * lost after every restart, and on every fresh device.
 */
describe("public room: the stored state folds in passes (1.4.5, D2)", () => {
  const fundador = generateIdentity(CASA)
  const bruno = generateIdentity(CASA)
  const carla = generateIdentity(CASA)
  const mod = corpo(fundador, { t: "role.define", role: "mod", name: "Mod", powers: ["gerircargos", "banir"], rank: 5, definedAt: 10 })
  const ajuda = corpo(bruno, { t: "role.define", role: "ajuda", name: "Ajuda", powers: [], rank: 1, definedAt: 20 })
  const extra = corpo(fundador, { t: "role.define", role: "extra", name: "Extra", powers: [], rank: 2, definedAt: 25 })
  // Bruno gives Carla his role: needs the role and Bruno's power.
  const paraCarla = corpo(bruno, { t: "role.assign", subject: carla.address, roles: ["ajuda"], assignedAt: 30 })
  // The founder's newest assignment of Bruno: the stored one, at the highest seq.
  const paraBruno = corpo(fundador, { t: "role.assign", subject: bruno.address, roles: ["mod", "extra"], assignedAt: 40 })
  // A room by Bruno's role? No: a room needs `gerirsalas`; Bruno does not have it and it stays refused.
  const sala = corpo(bruno, { t: "channel.meta", room: "geral", name: "geral", kind: "text", category: "", updatedAt: 50 })
  const guardado = [mod, ajuda, extra, paraCarla, sala, paraBruno]

  it("in seq order, once, the role and Carla's assignment were lost (the 1.4.4 fold)", () => {
    const uma = new PermissoesDaSalaPublica(fundador.address)
    for (const evento of guardado) uma.aplicar(evento)
    expect(uma.estado.cargosDe(carla.address)).toEqual([])
    expect(uma.estado.cargo("ajuda")).toBeUndefined()
  })

  it("in passes, roles first, every stored change the rules allow is taken, and nothing they refuse", () => {
    const dobra = new PermissoesDaSalaPublica(fundador.address)
    const falta = dobrarEstadoGuardado(dobra, guardado)
    expect(dobra.estado.cargo("ajuda")).toEqual({ powers: [], rank: 1 })
    expect(dobra.estado.cargosDe(carla.address)).toEqual(["ajuda"])
    expect(dobra.estado.cargosDe(bruno.address)).toEqual(["mod", "extra"])
    // Bruno still may not make a room: the fold never widens a power.
    expect(falta).toEqual([sala])
    expect(eDeCargos(mod) && eDeCargos(paraBruno) && !eDeCargos(sala)).toBe(true)
  })

  it("without a founder nothing is taken (fail closed), as before", () => {
    const sem = new PermissoesDaSalaPublica(null)
    expect(dobrarEstadoGuardado(sem, guardado)).toHaveLength(guardado.length)
  })
})

describe("public room: signed light names (1.4.5, F3)", () => {
  const ana = generateIdentity(CASA)
  const bruno = generateIdentity(CASA)

  it("a signed name verifies for its room only, and a changed name, author or version does not", async () => {
    const nome = assinarNomePublico(ana, SALA, "Ana Lopes", 1234)
    expect(await verificarNomePublico(nome, SALA)).toMatchObject({ autor: ana.address, nome: "Ana Lopes", em: 1234 })
    expect(await verificarNomePublico(nome, "!outra:orwell.test")).toBeNull()
    expect(await verificarNomePublico({ ...nome, nome: "Outra" }, SALA)).toBeNull()
    expect(await verificarNomePublico({ ...nome, em: 1235 }, SALA)).toBeNull()
    expect(await verificarNomePublico({ ...nome, autor: bruno.address }, SALA)).toBeNull()
    // Bruno's device with Ana's certificate: the chain fails.
    expect(await verificarNomePublico({ ...nome, ap: toBase64(bruno.deviceSigningPublicKey) }, SALA)).toBeNull()
    expect(NomesSelados.safeParse([nome]).success).toBe(true)
  })

  it("carries nothing but the name and its version", () => {
    const nome = assinarNomePublico(ana, SALA, "Ana", 1)
    expect(Object.keys(nome).sort()).toEqual(["ap", "as", "autor", "canal", "cert", "ck", "em", "nome", "v"])
    expect(() => assinarNomePublico(ana, SALA, "", 1)).toThrow()
    expect(() => assinarNomePublico(ana, SALA, "x".repeat(65), 1)).toThrow()
  })

  it("the frames of names parse, and a key that is not 32 bytes or a list over 100 does not", () => {
    const chave = toBase64(new Uint8Array(32).fill(1))
    expect(parseClientFrame({ t: "pub.names.ask", canal: SALA, chave, quem: [ana.address] }).t).toBe("pub.names.ask")
    expect(() => parseClientFrame({ t: "pub.names.ask", canal: SALA, chave: "curta", quem: [ana.address] })).toThrow()
    expect(() => parseClientFrame({ t: "pub.names.ask", canal: SALA, chave, quem: Array.from({ length: 101 }, (_, i) => `@${i}:x`) })).toThrow()
    expect(parseServerFrame({ t: "pub.names", canal: SALA, pedido: "p", selado: "AAAA" }).t).toBe("pub.names")
    expect(parseServerFrame({ t: "pub.names.asked", canal: SALA, pedido: "p", chave, quem: [ana.address] }).t).toBe("pub.names.asked")
  })
})
