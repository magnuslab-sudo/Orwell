import { ROLE_RANK_MAX } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { planRoleRanks } from "./roleRanks.js"

/**
 * The fewest `role.define` events for a new role order (1.4.7, roles
 * redesign). A drag sends only the roles whose rank must change; the public
 * room takes 30 state sends a minute per account, so a reorder that
 * renumbers every role is the founder-migration failure class.
 */

type Fila = { role: string; rank: number }[]

/** Applies the plan and returns the ranks top to bottom. */
function depois(ordem: Fila, plano: Map<string, number>): number[] {
  return ordem.map((papel) => plano.get(papel.role) ?? papel.rank)
}

function estritamenteDescendente(ranks: number[]): boolean {
  return ranks.every((rank, i) => i === 0 || rank < (ranks[i - 1] as number))
}

/** Dense ranks N..1, top to bottom, as a 1.4.6 client leaves them. */
function denso(n: number): Fila {
  return Array.from({ length: n }, (_, i) => ({ role: `r${i}`, rank: n - i }))
}

function mover(fila: Fila, de: number, para: number): Fila {
  const nova = [...fila]
  const [item] = nova.splice(de, 1)
  nova.splice(para, 0, item as Fila[number])
  return nova
}

describe("planRoleRanks: the fewest roles change rank (1.4.7)", () => {
  it("an order that already holds changes nothing", () => {
    expect(planRoleRanks(denso(5)).size).toBe(0)
  })

  it("the worst drag, bottom to top of 15 dense roles, changes one role", () => {
    const ordem = mover(denso(15), 14, 0)
    const plano = planRoleRanks(ordem)
    expect(plano.size).toBe(1)
    expect(plano.get("r14")).toBe(16)
    expect(estritamenteDescendente(depois(ordem, plano))).toBe(true)
  })

  it("top to bottom changes one role while there is room above Everyone", () => {
    const ordem = mover(denso(15), 0, 14)
    const plano = planRoleRanks(ordem)
    expect(plano.size).toBe(1)
    expect(plano.get("r0")).toBe(0)
  })

  it("with no room below, it changes as few as it must, and never goes under 0", () => {
    const fila: Fila = [
      { role: "a", rank: 2 },
      { role: "b", rank: 1 },
      { role: "c", rank: 0 },
    ]
    const ordem = mover(fila, 0, 2)
    const plano = planRoleRanks(ordem)
    const ranks = depois(ordem, plano)
    expect(estritamenteDescendente(ranks)).toBe(true)
    expect(Math.min(...ranks)).toBeGreaterThanOrEqual(0)
    expect(plano.size).toBe(2)
  })

  it("a move into a full gap in the middle changes few roles, not all", () => {
    const ordem = mover(denso(15), 14, 7)
    const plano = planRoleRanks(ordem)
    const ranks = depois(ordem, plano)
    expect(estritamenteDescendente(ranks)).toBe(true)
    expect(plano.size).toBeLessThanOrEqual(8)
  })

  it("never reordered (every role at 0): every role but one gets a rank, all different", () => {
    const fila: Fila = ["a", "b", "c", "d"].map((role) => ({ role, rank: 0 }))
    const plano = planRoleRanks(fila)
    expect(plano.size).toBe(3)
    expect(depois(fila, plano)).toEqual([3, 2, 1, 0])
  })

  it("ranks stay inside the locked places: from 0 to the cap", () => {
    const fila: Fila = [
      { role: "a", rank: ROLE_RANK_MAX },
      { role: "b", rank: ROLE_RANK_MAX - 1 },
    ]
    const ordem = mover(fila, 1, 0)
    const ranks = depois(ordem, planRoleRanks(ordem))
    expect(estritamenteDescendente(ranks)).toBe(true)
    expect(Math.max(...ranks)).toBeLessThanOrEqual(ROLE_RANK_MAX)
  })

  it("a long run of random drags keeps the order strict and changes one or two roles a drag on average", () => {
    let fila = denso(15)
    let total = 0
    let semente = 7
    const aleatorio = (n: number): number => {
      semente = (semente * 1103515245 + 12345) % 2 ** 31
      return semente % n
    }
    for (let i = 0; i < 200; i++) {
      const ordem = mover(fila, aleatorio(15), aleatorio(15))
      const plano = planRoleRanks(ordem)
      total += plano.size
      fila = ordem.map((papel) => ({ role: papel.role, rank: plano.get(papel.role) ?? papel.rank }))
      expect(estritamenteDescendente(fila.map((papel) => papel.rank))).toBe(true)
    }
    expect(total / 200).toBeLessThan(2.5)
  })
})
