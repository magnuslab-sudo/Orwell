/**
 * The channels the account left or deleted on purpose (fix of 30/11/2026).
 *
 * The "joining the channel" line in the sidebar is `Session.seatsPending`: the
 * channels this device asks a seat in (`lugaresPorPedir`) or lost the group
 * state of. Two paths kept a channel there after the account left it:
 *
 * - An old Welcome for it, re-delivered by `welcome.resync` ("Sync the
 *   account", an unblock) after `forgetChannel` had removed every local trace,
 *   could not open (its key package was spent), and a dead Welcome for a
 *   channel with no group is a lost seat: back into `lugaresPorPedir`, with a
 *   fresh `desde` at every re-delivery.
 * - A sibling device still waiting for its own seat there never heard of the
 *   exit: it has no group to read the `member.left` with. The members no
 *   longer hold the account in the tree, so nobody answers its requests.
 *
 * The mark keeps the exit. It travels to siblings in `estado.fichas` (the
 * optional `saidos` field, which an older sibling drops), and a Welcome newer
 * than the mark (a new invite) clears it.
 *
 * Pure: the session reads and writes the vault, this decides.
 */

import { temGrupo } from "./grupos/armazemDeGrupos.js"
import { SAIDOS_MAX } from "@enclave/protocol"
import type { VaultContents } from "./vault.js"

/*
  Marks kept: `SAIDOS_MAX`, the cap of the field siblings receive. Above it,
  the oldest go: a channel left that long ago has no Welcome left on the server.
*/

/**
 * How long a seat request stays open with nobody answering. Past it, the
 * request is dropped and the "joining" line leaves the list (it was thirty
 * days, the server's Welcome retention: the line stayed for a month).
 */
export const PRAZO_DO_LUGAR_MS = 7 * 24 * 60 * 60_000

/** The time the account left this channel, or `undefined`. */
export function saidaDe(contents: Pick<VaultContents, "canaisSaidos">, canal: string): number | undefined {
  const at = contents.canaisSaidos?.[canal]
  return typeof at === "number" && Number.isFinite(at) ? at : undefined
}

/** Keep the newest `SAIDOS_MAX` marks. */
function aparar(marcas: Record<string, number>): Record<string, number> {
  const entradas = Object.entries(marcas)
  if (entradas.length <= SAIDOS_MAX) return marcas
  return Object.fromEntries(entradas.sort((a, b) => b[1] - a[1]).slice(0, SAIDOS_MAX))
}

/**
 * Record an exit at `at`. An older mark gives way, a newer one stays.
 * Returns whether the vault changed.
 */
export function marcarSaida(contents: VaultContents, canal: string, at: number): boolean {
  if (!Number.isFinite(at) || at <= 0) return false
  const actual = saidaDe(contents, canal)
  if (actual !== undefined && actual >= at) return false
  contents.canaisSaidos = aparar({ ...contents.canaisSaidos, [canal]: Math.floor(at) })
  return true
}

/** The account is in the channel again (a Welcome opened). */
export function esquecerSaida(contents: VaultContents, canal: string): boolean {
  if (contents.canaisSaidos?.[canal] === undefined) return false
  const { [canal]: _saida, ...resto } = contents.canaisSaidos
  contents.canaisSaidos = resto
  return true
}

/**
 * A Welcome that did not open, received at `quando` (the server minute): is it
 * from before the exit? Then it is an old invite and asks for nothing. A
 * newer one is a new invite: the mark goes, and the seat is asked as always.
 */
export function welcomeAntesDaSaida(contents: Pick<VaultContents, "canaisSaidos">, canal: string, quando: number): boolean {
  const saida = saidaDe(contents, canal)
  return saida !== undefined && quando <= saida
}

/** The marks to send to siblings: the newest `SAIDOS_MAX`. */
export function saidasParaOsIrmaos(contents: Pick<VaultContents, "canaisSaidos">): Record<string, number> {
  return aparar({ ...contents.canaisSaidos })
}

/**
 * Whether a seat request is past its deadline. `desde` is when it started:
 * a request that nobody answered in `PRAZO_DO_LUGAR_MS` is dropped.
 */
export function lugarCaducado(desde: number, agora: number): boolean {
  return agora - desde > PRAZO_DO_LUGAR_MS
}

/**
 * The seat requests to drop once, on the first start with this fix: those with
 * no trace of the channel on this device (no history, no state book, nothing in
 * the history plan from a sibling). Every legitimate request has one: a new
 * device asks for the channels of the history it received, and a lost group
 * state leaves its history. A request with nothing behind it is the dead Welcome
 * of a channel the account left before this fix, which had no mark yet.
 */
export function lugaresSemRasto(contents: VaultContents): string[] {
  const plano = contents.historico?.plano?.canais ?? {}
  return Object.keys(contents.lugaresPorPedir ?? {}).filter(
    (canal) =>
      !temGrupo(contents, canal) &&
      (contents.history[canal]?.length ?? 0) === 0 &&
      (contents.estadoDoCanal?.[canal]?.length ?? 0) === 0 &&
      plano[canal] === undefined,
  )
}
