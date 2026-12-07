import { ROLE_RANK_MAX } from "@enclave/protocol"

/**
 * The new ranks for a role order, changing as few roles as it can (1.4.7,
 * roles redesign).
 *
 * **Why.** Each changed rank is one signed `role.define`. In the public room
 * an account has 30 state sends a minute (`enviosPorMinuto`). Up to 1.4.6 a
 * reorder wrote dense ranks N..1, so moving the bottom role to the top
 * rewrote every role: N events for one drag, and two drags of 15 roles hit the
 * bucket. That is the founder-migration failure class.
 *
 * **How.** Ranks are sparse: only their order counts. The roles that can keep
 * their rank are the longest run, in the new order, whose ranks fall strictly
 * and leave enough whole numbers between two kept roles for the roles moved
 * between them. Every other role gets a rank in its gap: above the top kept
 * role it counts up from it, below the bottom one it counts down to 0, and
 * between two it spreads evenly, so the next drag into that gap finds room.
 * Moving the bottom role to the top, or the top role to the bottom while the
 * bottom rank is over 0, changes one role.
 *
 * Ranks stay inside the locked places (`roleRankWithinBounds`): from 0, just
 * above Everyone, to `ROLE_RANK_MAX`, below `admin` and the founder.
 *
 * `ordem` is top to bottom, each role with the rank it holds now. Returns only
 * the roles whose rank changes. O(n²) in the number of roles.
 */
export function planRoleRanks(ordem: readonly { role: string; rank: number }[], tecto = ROLE_RANK_MAX): Map<string, number> {
  const n = ordem.length
  // Index 0 is a top sentinel (one past the cap), n + 1 a bottom one (Everyone, -1).
  const rank = (i: number): number => (i === 0 ? tecto + 1 : i === n + 1 ? -1 : (ordem[i - 1]?.rank ?? 0))
  const cabe = (i: number): boolean => {
    const r = rank(i)
    return i === 0 || i === n + 1 || (Number.isInteger(r) && r >= 0 && r <= tecto)
  }
  // Two kept roles i < j leave room for the j - i - 1 roles between them.
  const compativel = (i: number, j: number): boolean => rank(i) - rank(j) >= j - i
  const melhor: number[] = new Array<number>(n + 2).fill(-1)
  const antes: number[] = new Array<number>(n + 2).fill(-1)
  melhor[0] = 0
  for (let j = 1; j <= n + 1; j++) {
    if (!cabe(j)) continue
    for (let i = 0; i < j; i++) {
      const base = melhor[i] as number
      if (base < 0 || !compativel(i, j)) continue
      if (base + 1 > (melhor[j] as number)) {
        melhor[j] = base + 1
        antes[j] = i
      }
    }
  }
  const guardados: number[] = []
  for (let j = n + 1; j > 0; j = antes[j] as number) guardados.unshift(j)
  guardados.unshift(0)

  const plano = new Map<string, number>()
  for (let k = 0; k + 1 < guardados.length; k++) {
    const cima = guardados[k] as number
    const baixo = guardados[k + 1] as number
    const entre = baixo - cima - 1
    if (entre === 0) continue
    const alto = rank(cima)
    const fundo = rank(baixo)
    for (let m = 1; m <= entre; m++) {
      let novo: number
      if (cima === 0) novo = fundo + (entre - m + 1)
      else if (baixo === n + 1) novo = alto - m
      else novo = alto - Math.floor((m * (alto - fundo)) / (entre + 1))
      const papel = ordem[cima + m - 1]
      if (papel && papel.rank !== novo) plano.set(papel.role, novo)
    }
  }
  return plano
}
