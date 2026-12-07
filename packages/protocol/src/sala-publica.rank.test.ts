import { describe, expect, it } from "vitest"
import { toBase64 } from "./canonical.js"
import { generateIdentity, type Identity } from "./identity.js"
import { parseServerName } from "./ids.js"
import { Payload, ROLE_RANK_MAX } from "./payload.js"
import { alturaDoCargo, CARGO_TODOS, podeGerirCargo, roleRankWithinBounds } from "./permissoes.js"
import { PermissoesDaSalaPublica, type CorpoPublico } from "./sala-publica.js"

/**
 * The role order (1.4.7, roles redesign). Founder on top and Everyone at the
 * bottom are locked: no role goes above the founder or the built-in admin, and
 * none goes below Everyone. Nobody but the founder ranks a role at or above
 * their own highest role. The rule lives in the shared fold, so the server and
 * every client refuse a changed client's event, not only the screen.
 */

const CASA = parseServerName("orwell.test")
const SALA = "!orwell:orwell.test"

let n = 0
function corpo(quem: Identity, p: Record<string, unknown>): CorpoPublico {
  return { v: 1, canal: SALA, autor: quem.address, ap: toBase64(quem.deviceSigningPublicKey), n: ++n, em: 1_800_000_000_000 + n, k: "payload", p }
}

function sala(): { dobra: PermissoesDaSalaPublica; fundador: Identity; admin: Identity; mod: Identity; carla: Identity } {
  const fundador = generateIdentity(CASA)
  const admin = generateIdentity(CASA)
  const mod = generateIdentity(CASA)
  const carla = generateIdentity(CASA)
  const dobra = new PermissoesDaSalaPublica(fundador.address)
  const passos = [
    corpo(fundador, { t: "role.define", role: "chefe", name: "Chefe", powers: ["gerircargos"], rank: 5, definedAt: 10 }),
    corpo(fundador, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: 2, definedAt: 11 }),
    corpo(fundador, { t: "role.assign", subject: admin.address, roles: ["admin"], assignedAt: 12 }),
    corpo(fundador, { t: "role.assign", subject: mod.address, roles: ["chefe"], assignedAt: 13 }),
  ]
  for (const passo of passos) expect(dobra.aplicar(passo)).toBe(true)
  return { dobra, fundador, admin, mod, carla }
}

describe("role order: Founder and Everyone are locked (1.4.7)", () => {
  it("nobody moves a role below Everyone: a negative rank is refused, the founder's too", () => {
    const { dobra, fundador, admin } = sala()
    expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: -1, definedAt: 20 }))).toBe(false)
    expect(dobra.aplicar(corpo(admin, { t: "role.define", role: "novo", name: "Novo", powers: [], rank: -5, definedAt: 21 }))).toBe(false)
    expect(dobra.estado.cargo("guia")).toEqual({ powers: [], rank: 2 })
    expect(dobra.estado.cargo("novo")).toBeUndefined()
  })

  it("nobody moves a role to the founder's place: a rank over the cap is refused, the founder's too", () => {
    const { dobra, fundador, admin } = sala()
    for (const rank of [ROLE_RANK_MAX + 1, Number.MAX_SAFE_INTEGER]) {
      expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: "guia", name: "Guia", powers: [], rank, definedAt: 20 + rank % 7 }))).toBe(false)
      expect(dobra.aplicar(corpo(admin, { t: "role.define", role: "guia", name: "Guia", powers: [], rank, definedAt: 30 + rank % 7 }))).toBe(false)
    }
    expect(dobra.estado.cargo("guia")).toEqual({ powers: [], rank: 2 })
    // At the cap is still a role's place.
    expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: ROLE_RANK_MAX, definedAt: 40 }))).toBe(true)
  })

  it("a rank that is not a whole number is refused, not read as the old one", () => {
    const { dobra, fundador } = sala()
    expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: 1.5, definedAt: 20 }))).toBe(false)
    expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: "9", definedAt: 21 }))).toBe(false)
  })

  it("Everyone keeps its place whatever rank a define of it carries", () => {
    const { dobra, fundador } = sala()
    expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: CARGO_TODOS, name: "todos", powers: ["escrever"], rank: 7, definedAt: 20 }))).toBe(true)
    expect(alturaDoCargo(dobra.estado, CARGO_TODOS)).toBe(-1)
  })

  it("an old writer with no rank still passes, and keeps the rank it had", () => {
    const { dobra, fundador } = sala()
    expect(dobra.aplicar(corpo(fundador, { t: "role.define", role: "guia", name: "Guia 2", powers: [], definedAt: 20 }))).toBe(true)
    expect(dobra.estado.cargo("guia")?.rank).toBe(2)
  })
})

describe("role order: nobody but the founder ranks at or above their own role (1.4.7)", () => {
  it("a delegated manager ranks below their role, never at or above it", () => {
    const { dobra, mod } = sala()
    expect(dobra.aplicar(corpo(mod, { t: "role.define", role: "ajuda", name: "Ajuda", powers: [], rank: 5, definedAt: 20 }))).toBe(false)
    expect(dobra.aplicar(corpo(mod, { t: "role.define", role: "ajuda", name: "Ajuda", powers: [], rank: 6, definedAt: 21 }))).toBe(false)
    expect(dobra.aplicar(corpo(mod, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: 5, definedAt: 22 }))).toBe(false)
    expect(dobra.aplicar(corpo(mod, { t: "role.define", role: "ajuda", name: "Ajuda", powers: [], rank: 4, definedAt: 23 }))).toBe(true)
    expect(dobra.aplicar(corpo(mod, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: 3, definedAt: 24 }))).toBe(true)
  })

  it("a member with no role management ranks nothing", () => {
    const { dobra, carla } = sala()
    expect(dobra.aplicar(corpo(carla, { t: "role.define", role: "guia", name: "Guia", powers: [], rank: 1, definedAt: 20 }))).toBe(false)
  })

  it("the shared rule says the same for MLS communities (podeGerirCargo)", () => {
    const { dobra, fundador, admin, mod } = sala()
    const estado = dobra.estado
    expect(podeGerirCargo(estado, fundador.address, "guia", { depois: { powers: [], rank: -1 } })).toBe(false)
    expect(podeGerirCargo(estado, admin.address, "guia", { depois: { powers: [], rank: ROLE_RANK_MAX + 1 } })).toBe(false)
    expect(podeGerirCargo(estado, fundador.address, "guia", { depois: { powers: [], rank: ROLE_RANK_MAX } })).toBe(true)
    expect(podeGerirCargo(estado, mod.address, "guia", { depois: { powers: [], rank: 5 } })).toBe(false)
    expect(podeGerirCargo(estado, mod.address, "guia", { depois: { powers: [], rank: 4 } })).toBe(true)
  })

  it("roleRankWithinBounds: absent passes (an old writer), a whole number from 0 to the cap passes", () => {
    expect(roleRankWithinBounds(undefined)).toBe(true)
    expect(roleRankWithinBounds(0)).toBe(true)
    expect(roleRankWithinBounds(ROLE_RANK_MAX)).toBe(true)
    for (const fora of [-1, ROLE_RANK_MAX + 1, 1.5, "3", null, Number.NaN]) expect(roleRankWithinBounds(fora)).toBe(false)
  })

  it("in MLS the payload schema already drops an out-of-bounds rank, with the same cap", () => {
    for (const rank of [-1, ROLE_RANK_MAX + 1]) {
      const lido = Payload.parse({ t: "role.define", role: "guia", name: "Guia", powers: [], rank, definedAt: 1 })
      expect(lido.t === "role.define" && lido.rank).toBeUndefined()
    }
  })
})
