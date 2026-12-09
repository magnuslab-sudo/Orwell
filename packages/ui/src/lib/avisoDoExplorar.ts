/**
 * "This community is public in Explore", once per device (1.4.11, T62).
 *
 * A member who does not manage a community gets ONE bell notice when it is listed in Explore.
 * Which communities this device already told about lives here, in `localStorage`, per account.
 * Storage can be missing or refuse (private window, blocked site data): then the notice can
 * come again on a later start, which is better than a crash or no notice at all.
 */

const CHAVE = "orwell.explore.publicNotice"
/** A bound on what the list keeps: the oldest go first. */
const MAXIMO = 200

function chaveDe(conta: string): string {
  return `${CHAVE}:${conta}`
}

function lidos(conta: string): string[] {
  try {
    const bruto = localStorage.getItem(chaveDe(conta))
    const lista: unknown = bruto ? JSON.parse(bruto) : []
    return Array.isArray(lista) ? lista.filter((c): c is string => typeof c === "string") : []
  } catch {
    return []
  }
}

/** True when this device already told this account that `canal` is public in Explore. */
export function jaAvisadoDoExplorar(conta: string, canal: string): boolean {
  return lidos(conta).includes(canal)
}

/** Remember that this device told this account about `canal`. */
export function marcarAvisadoDoExplorar(conta: string, canal: string): void {
  const lista = lidos(conta)
  if (lista.includes(canal)) return
  try {
    localStorage.setItem(chaveDe(conta), JSON.stringify([...lista, canal].slice(-MAXIMO)))
  } catch {
    // No storage: nothing to keep. See the comment at the top.
  }
}
