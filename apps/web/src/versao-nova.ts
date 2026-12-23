/**
 * What this tab does when it learns a new version is out (1.4.17).
 *
 * It stops writing: it releases the account (disconnects, saves, seals the
 * vault), so code of the old version does not keep writing a vault the new
 * version owns. Releasing the account also leaves the call. Before, that
 * happened at once, and every deploy ended every call of the web within the
 * three minutes of the version watch.
 *
 * With a call open the tab now waits for the call to end, and says so in the
 * banner: the person can reload at once, which ends the call, or finish the
 * call first. Until then the old code keeps writing, for the length of one
 * call. `avisar(true)` is the banner of a tab that waits; `avisar(false)` is
 * the banner of a tab that stopped.
 */
export interface PortasDaVersaoNova {
  emChamada: () => boolean
  /** Show the banner. `aEspera`: a call is open, and the tab stops when it ends. */
  avisar: (aEspera: boolean) => void
  /** Release the account. Called once. */
  parar: () => void
}

/** How often the tab asks whether the call ended. */
export const PASSO_DA_ESPERA_MS = 2_000

export function pararPelaVersaoNova(portas: PortasDaVersaoNova): void {
  if (!portas.emChamada()) {
    portas.avisar(false)
    portas.parar()
    return
  }
  portas.avisar(true)
  const relogio = setInterval(() => {
    if (portas.emChamada()) return
    clearInterval(relogio)
    portas.avisar(false)
    portas.parar()
  }, PASSO_DA_ESPERA_MS)
}
