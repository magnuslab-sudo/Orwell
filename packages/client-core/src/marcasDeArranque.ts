/**
 * Startup marks: `performance.mark("orwell:<phase>")`, once per page.
 *
 * The phone start was slow and nobody could say where the time went
 * (12/11/2026). These marks split it: vault open, socket open, logged in,
 * channels restored, catch-up done, connect done. `scripts/medir-arranque-telemovel.mjs`
 * reads them with `performance.getEntriesByType("mark")`.
 *
 * Only the FIRST time each phase happens in the page: reconnections would add
 * one entry per phase per reconnect, forever, to a buffer nobody empties. They
 * carry no content, only a name and a time, so they are safe to leave in
 * production builds.
 */
const vistas = new Set<string>()

/**
 * The catch-up of one channel on the first connection of the page, as a
 * `performance.measure` named `orwell:recuperar` with the counts in `detail`:
 * how many events came, how many were commits, and how long it took. Once
 * per channel. No content: the channel address is already in the page.
 */
const recuperados = new Set<string>()

export function medirRecuperacao(canal: string, inicio: number, eventos: number, commits: number): void {
  if (recuperados.has(canal)) return
  recuperados.add(canal)
  try {
    globalThis.performance?.measure?.("orwell:recuperar", { start: inicio, end: globalThis.performance.now(), detail: { canal, eventos, commits } })
  } catch {
    // A runtime without User Timing level 3: a measurement aid only.
  }
}

/**
 * The startup steps, a closed list: the crash signal carries the last one this
 * page reached, and the size of the vault file, so a death in the "unlock"
 * phase says where it happened and on how big a vault (25/11/2026).
 */
export const STARTUP_STEPS = [
  "bundle",
  "kdf-inicio",
  "kdf-fim",
  "cofre-lido",
  "cofre-decifrado",
  "cofre-lido-json",
  "cofre-aberto",
  "app",
  "ligar",
  "socket-aberto",
  "auth-ok",
  "recuperado",
  "chaves",
  "perfil",
  "ligado",
] as const
export type StartupStep = (typeof STARTUP_STEPS)[number]

export interface StartupProgress {
  step?: StartupStep
  vaultBytes?: number
}

let lastStep: StartupStep | undefined
let vaultBytes: number | undefined
let progressListener: (() => void) | null = null

/** The last startup step reached and the size of the vault file last read or written. */
export function startupProgress(): StartupProgress {
  return { ...(lastStep ? { step: lastStep } : {}), ...(vaultBytes !== undefined ? { vaultBytes } : {}) }
}

/** Called on each new step (once per step per page). One listener: the crash signal's mark. */
export function onStartupProgress(listener: (() => void) | null): void {
  progressListener = listener
}

/** The vault file has this many bytes (read at the gate or the opening, or written). */
export function noteVaultFileSize(bytes: number): void {
  vaultBytes = bytes
}

/** The last vault file size seen (written or read), in bytes; 0 before any. The media store keeps room for it (A-107). */
export function vaultFileSize(): number {
  return typeof vaultBytes === "number" ? vaultBytes : 0
}

let retainedLiveSource: (() => number) | null = null

/** The session says where its held live bytes are counted (`#bytesRetidos`). One source: the last session. */
export function setRetainedLiveSource(source: (() => number) | null): void {
  retainedLiveSource = source
}

/** The bytes of live frames the session holds now, out of order. `undefined` with no session. Never throws. */
export function retainedLiveBytes(): number | undefined {
  try {
    return retainedLiveSource?.()
  } catch {
    return undefined
  }
}

/** For tests: forget the steps and the size. */
export function resetStartupProgress(): void {
  lastStep = undefined
  vaultBytes = undefined
  vistas.clear()
}

export function marcarArranque(fase: string): void {
  if (vistas.has(fase)) return
  vistas.add(fase)
  if ((STARTUP_STEPS as readonly string[]).includes(fase)) {
    lastStep = fase as StartupStep
    try {
      progressListener?.()
    } catch {
      // The mark is a measurement aid, never a reason to fail.
    }
  }
  try {
    globalThis.performance?.mark?.(`orwell:${fase}`)
  } catch {
    // A runtime without User Timing: the mark is a measurement aid, never a reason to fail.
  }
}
