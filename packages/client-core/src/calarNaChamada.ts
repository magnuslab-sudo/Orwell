import type { Participant } from "./call.js"

/**
 * A timed-out member in voice (1.4.11, owner): the rules, apart from the call engine.
 *
 * The timeout is the community's (`role.assign.mute`, `sessao/moderacao.ts`). In a voice
 * room the member may stay and listen, but every device that holds the timeout keeps their
 * microphone, camera and screen off until it ends: their own app does not turn them on, and
 * every receiver disables the tracks that come from them. An old app that does not know the
 * timeout may still send media; a receiver on this core neither plays nor shows it.
 *
 * Disabling (`enabled = false`) and not closing: the person stays in the call, and when the
 * timeout ends the same tracks play again with no new negotiation. Only the tracks THIS rule
 * disabled are turned back on (`desligadas`): a track disabled for another reason stays so.
 */

/** Whether a timeout read `ate` (ms since epoch, or null) holds `agora`. */
export function calado(ate: number | null | undefined, agora: number): boolean {
  return typeof ate === "number" && ate > agora
}

/** Every track a participant brings: voice and face, screen and music. */
function faixasDe(p: Participant): MediaStreamTrack[] {
  return [p.stream, p.screen, p.musica].flatMap((fluxo) => fluxo?.getTracks() ?? [])
}

/**
 * One participant as a receiver must draw it: timed out, their tracks disabled and the
 * participant marked without microphone, camera, screen or music; not timed out, the tracks
 * this rule disabled are turned back on and the participant goes as it came.
 */
export function aplicarSilencio(p: Participant, estaCalado: boolean, desligadas: WeakSet<MediaStreamTrack>): Participant {
  if (!estaCalado) {
    for (const faixa of faixasDe(p)) {
      if (!desligadas.has(faixa)) continue
      faixa.enabled = true
      desligadas.delete(faixa)
    }
    return p
  }
  for (const faixa of faixasDe(p)) {
    if (faixa.enabled) {
      faixa.enabled = false
      desligadas.add(faixa)
    }
  }
  return { ...p, micMuted: true, video: false, screen: null, ecraOferecido: false, musica: null, aTocar: null }
}

/** The next moment a timeout among `ates` ends after `agora`, or null: when the call looks again. */
export function proximoFim(ates: Iterable<number | null>, agora: number): number | null {
  let proximo: number | null = null
  for (const ate of ates) if (calado(ate, agora) && (proximo === null || (ate as number) < proximo)) proximo = ate as number
  return proximo
}
