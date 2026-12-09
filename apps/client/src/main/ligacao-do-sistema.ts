/**
 * Invite links the SYSTEM hands to the installed app (1.4.11).
 *
 * A community is joined only by opening its link. Outside the app, an https link
 * opens the browser; the web page there offers "Open in the Orwell app", which is
 * the same link with the `orwell:` scheme. The system starts this app with it:
 *
 *  - Windows and Linux: in `argv` (`process.argv` at the first launch; the
 *    `second-instance` event when the app already runs, by the single-instance lock);
 *  - macOS: the `open-url` event, before or after `ready`.
 *
 * This module turns the link into its https form and keeps it until the window
 * listens. The window reads it as a link clicked inside the app
 * (`packages/ui/src/lib/ligacaoInterna.ts`): only links of the account's own server
 * are taken, a `/l/` link joins, a pairing link never opens.
 *
 * No Electron here, so the decisions are tested without a window; `index.ts` wires
 * them. The secret is in the fragment: nothing here writes a link to a log.
 */

/** The scheme registered with the system (`app.setAsDefaultProtocolClient`) and in the installers. */
export const ESQUEMA_DA_APP = "orwell"

/** The same cap as the parsers in the core and the UI. */
const TECTO = 2048

/** At most this many links wait for the window: a flood of launches keeps only the newest. */
const MAXIMO_A_ESPERA = 4

/**
 * The https form of a link the system gave, or `null`.
 *
 * `orwell://<host>/<path>#<fragment>` becomes `https://<host>/<path>#<fragment>`;
 * an `https:` link passes as it is. Nothing else: no `http:`, no `file:`, no
 * credentials in the address, nothing over the cap.
 */
export function lerLigacaoDoSistema(texto: string): string | null {
  if (typeof texto !== "string" || texto.length === 0 || texto.length > TECTO) return null
  const https = texto.startsWith(`${ESQUEMA_DA_APP}://`) ? `https://${texto.slice(ESQUEMA_DA_APP.length + 3)}` : texto
  let url: URL
  try {
    url = new URL(https)
  } catch {
    return null
  }
  if (url.protocol !== "https:" || !url.host || url.username || url.password) return null
  return url.href
}

/** The first argument that is an `orwell:` link (Windows and Linux pass it with the switches). */
export function ligacaoNosArgumentos(argv: readonly string[]): string | null {
  for (const argumento of argv) {
    if (typeof argumento === "string" && argumento.startsWith(`${ESQUEMA_DA_APP}:`)) return lerLigacaoDoSistema(argumento)
  }
  return null
}

export interface CaixaDeLigacoes {
  /** A link from the system: straight to the window when it listens, else it waits. */
  receber: (texto: string) => void
  /** The window asks (after it subscribes): what waited, and from now on links go straight. */
  tirar: () => string[]
  /** The window (re)loads: links wait again until it asks. */
  esquecerJanela: () => void
}

export function criarCaixaDeLigacoes(enviar: (url: string) => void): CaixaDeLigacoes {
  const aEspera: string[] = []
  let janelaOuve = false
  return {
    receber(texto) {
      const url = lerLigacaoDoSistema(texto)
      if (!url) return
      if (janelaOuve) {
        enviar(url)
        return
      }
      aEspera.push(url)
      if (aEspera.length > MAXIMO_A_ESPERA) aEspera.splice(0, aEspera.length - MAXIMO_A_ESPERA)
    },
    tirar() {
      janelaOuve = true
      return aEspera.splice(0, aEspera.length)
    },
    esquecerJanela() {
      janelaOuve = false
    },
  }
}
