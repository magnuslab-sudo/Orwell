/**
 * Can this captured share audio carry the call back to everyone?
 *
 * The echo bug of 1.3.39: a person shares the screen or a window WITH sound, the
 * system audio comes from the system loopback, and the loopback holds everything
 * the computer plays, the call voices included. Everyone then hears themselves
 * back, with a delay.
 *
 * What removes the call voices from the loopback is `restrictOwnAudio` (Chromium
 * 140+, Windows and macOS: the capturing document's own audio is left out). We
 * always ask for it (`audio.restrictOwnAudio: true`), but asking is not getting:
 * an older browser ignores the member without an error, and the capture then
 * carries the call. This function reads what the browser actually GAVE.
 *
 * The rule:
 *
 *  - A **tab** (`displaySurface: "browser"`) gives the audio of that tab only.
 *    Our own tab is out of the picker (`selfBrowserSurface: "exclude"`), so a
 *    tab never carries the call.
 *  - A **screen** or a **window** gives system audio. It is safe only when the
 *    track says the restriction is on (`restrictOwnAudio: true` in its settings).
 *    When the settings do not say it, a browser that lists the constraint as
 *    supported applied it (we asked for it); one that does not know it did not.
 *  - An **unknown surface** (no `getSettings`, an engine that does not report it)
 *    keeps the audio: refusing there would remove the feature from everyone to
 *    guard against a case we cannot see. Every Chromium reports the surface.
 *
 * `true` means the audio can carry the call and must not be sent.
 */
export function somLevaAChamada(entrada: {
  /** `displaySurface` of the VIDEO track of the same capture. */
  superficie: string | undefined
  /** `restrictOwnAudio` from the AUDIO track settings, as the browser reports it. */
  restricaoAplicada: boolean | undefined
  /** `getSupportedConstraints().restrictOwnAudio`, or `undefined` where that API is missing. */
  restricaoSuportada: boolean | undefined
}): boolean {
  const { superficie, restricaoAplicada, restricaoSuportada } = entrada
  if (superficie !== "monitor" && superficie !== "window") return false
  if (restricaoAplicada === true) return false
  if (restricaoAplicada === false) return true
  return restricaoSuportada !== true
}

/** The same question, read from the real tracks and the real browser. */
export function somDaCapturaLevaAChamada(imagem: MediaStreamTrack | undefined, som: MediaStreamTrack): boolean {
  const ajustesDaImagem = lerAjustes(imagem)
  const ajustesDoSom = lerAjustes(som)
  const suportados =
    typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getSupportedConstraints === "function"
      ? (navigator.mediaDevices.getSupportedConstraints() as Record<string, unknown>)
      : undefined
  return somLevaAChamada({
    superficie: typeof ajustesDaImagem["displaySurface"] === "string" ? (ajustesDaImagem["displaySurface"] as string) : undefined,
    restricaoAplicada: typeof ajustesDoSom["restrictOwnAudio"] === "boolean" ? (ajustesDoSom["restrictOwnAudio"] as boolean) : undefined,
    restricaoSuportada: suportados ? suportados["restrictOwnAudio"] === true : undefined,
  })
}

function lerAjustes(faixa: MediaStreamTrack | undefined): Record<string, unknown> {
  try {
    const ajustes = typeof faixa?.getSettings === "function" ? faixa.getSettings() : undefined
    return (ajustes ?? {}) as Record<string, unknown>
  } catch {
    return {}
  }
}
