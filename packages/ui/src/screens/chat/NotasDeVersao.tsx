import { useLayoutEffect, useRef, useState } from "react"
import { CartaoNaoCarregou } from "../../components/EcraPreguicoso.js"
import { strings } from "../../strings.js"

/**
 * What is new in the newest version (only that one since 1.4.13, with a link to all
 * releases on GitHub), in the place of the room conversation "announcements"
 * in the official channel. Read-only.
 *
 * ## Why the page loads this way
 *
 * The page is static HTML generated at build time (`scripts/gerar-novidades.mjs`,
 * from `docs/novidades.json`) and goes INSIDE the bundle: nothing is fetched from
 * the site or the network, and it works on the desktop app and offline.
 *
 * To show it, there were two doors, and shadow was chosen (Shadow DOM):
 *
 * - An `iframe srcdoc` with `sandbox` opened a new document inside the app.
 *   Security policies from the web and the desktop app have `frame-src 'none'`.
 *   Whether an `srcdoc` passes those rules depends on the engine, and loosening
 *   them for a text page was the worst deal. A separate document also does not
 *   inherit the color the person chose.
 * - Shadow opens no document and navigates nowhere: it is a container with
 *   isolated styles. The `<style>` inside is inline style, which both policies
 *   already allow (`style-src 'unsafe-inline'`); there is no new `script-src`,
 *   because the page has no JavaScript. The page's rules do not leak to the app,
 *   the app's rules do not enter the page, and theme tokens (custom properties)
 *   cross over, so the accent the person chose gets in here.
 *
 * The page is its own chunk, loaded when it opens (1.3.31): 93 KB of text that
 * the main bundle carried for everyone, and a phone keeps the engine's copy of
 * every script it runs.
 *
 * `innerHTML` here is not the door that `RichText.tsx` closes: that text comes
 * from other people, this one comes from a repository file, escaped by the
 * generator and locked down by the `novidades.test.ts` test.
 */
export function NotasDeVersao() {
  const contentor = useRef<HTMLElement>(null)
  const [falhou, setFalhou] = useState(false)
  const [tentativa, setTentativa] = useState(0)

  useLayoutEffect(() => {
    const host = contentor.current
    if (!host) return
    // `shadowRoot ??`: React's strict mode runs the effect twice, and a second
    // `attachShadow` on the same element breaks.
    const sombra = host.shadowRoot ?? host.attachShadow({ mode: "open" })
    let vivo = true
    void import("../../novidades/novidades.gen.js").then(
      ({ NOVIDADES_HTML }) => {
        if (vivo) sombra.innerHTML = NOVIDADES_HTML
      },
      () => {
        if (vivo) setFalhou(true)
      },
    )
    return () => {
      vivo = false
    }
  }, [tentativa])

  if (falhou)
    return (
      <CartaoNaoCarregou
        onRetry={() => {
          setFalhou(false)
          setTentativa((n) => n + 1)
        }}
      />
    )
  return <section ref={contentor} className="notas-de-versao" aria-label={strings.novidades.titulo} />
}
