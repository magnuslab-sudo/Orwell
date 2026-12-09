/**
 * The feed view each account chose, on this device only (decision 6,
 * 2026-11-30).
 *
 * Not in the account prefs that sync: the view is a choice about a screen, and
 * a phone and a wide monitor want different ones. One key per account, so two
 * accounts on one device keep their own choice.
 *
 * Storage can be blocked (private window, cleared site data): every read and
 * write is guarded, and a blocked store reads as the default.
 */

export const VISTAS_DO_FEED = ["foco", "grelha", "lista"] as const
export type VistaDoFeed = (typeof VISTAS_DO_FEED)[number]

export const VISTA_POR_OMISSAO: VistaDoFeed = "foco"

export function chaveDaVista(conta: string): string {
  return `orwell:feed:vista:${conta}`
}

function eVista(valor: unknown): valor is VistaDoFeed {
  return typeof valor === "string" && (VISTAS_DO_FEED as readonly string[]).includes(valor)
}

function armazem(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

export function lerVista(conta: string | null, storage: Pick<Storage, "getItem"> | null = armazem()): VistaDoFeed {
  if (!conta || !storage) return VISTA_POR_OMISSAO
  try {
    const guardada = storage.getItem(chaveDaVista(conta))
    return eVista(guardada) ? guardada : VISTA_POR_OMISSAO
  } catch {
    return VISTA_POR_OMISSAO
  }
}

export function guardarVista(conta: string | null, vista: VistaDoFeed, storage: Pick<Storage, "setItem"> | null = armazem()): void {
  if (!conta || !storage) return
  try {
    storage.setItem(chaveDaVista(conta), vista)
  } catch {
    // Blocked storage: the choice lasts for this session only.
  }
}
