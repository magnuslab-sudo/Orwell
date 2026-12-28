/**
 * Moderation that devices enforce (1.4.11): the timeout (mute) and slow mode.
 *
 * The server only carries ciphertext, so it cannot refuse a message because of
 * what or how often someone writes. What holds the line is every honest
 * receiving device: it drops, in server order, a message that breaks a rule in
 * force at that point. The same rule on every device gives the same verdict,
 * so the conversation does not fork.
 *
 * What this does NOT do, and the interface must say so: an app older than
 * 1.4.11 ignores both rules. It still shows what a muted person writes, and a
 * muted person on an old app can still write. The messages are only hidden on
 * the devices that know the rule.
 *
 * Pure rules only. The session's state lives in `client-core/sessao/moderacao.ts`.
 */
import { MUTE_MAX_MS, SLOW_MODE_MAX_S } from "./payload.js"
import { alturaDe, mensagemPrecisaDeEscrita, permissoesEm, type EstadoDePermissoes } from "./permissoes.js"

/** The timeout lengths the interface offers, in milliseconds: 10 min, 1 h, 1 day, 1 week. */
export const DURACOES_DO_SILENCIO_MS = [10 * 60_000, 60 * 60_000, 86_400_000, 7 * 86_400_000] as const

/** The slow mode steps the interface offers, in seconds. 0 is off. */
export const SEGUNDOS_DO_MODO_LENTO = [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, SLOW_MODE_MAX_S] as const

/** Room for clock jitter between the sender's clock and the server minute, in slow mode. */
export const FOLGA_DO_MODO_LENTO_MS = 1_000

/** One timeout, as a device keeps it: until when, its own stamp, and who set it. */
export interface Silencio {
  ate: number
  at: number
  por: string
}

/**
 * Whether `actor` may time out (or lift the timeout of) `alvo`: `silenciar`,
 * the target below the actor (never the founder, never oneself, an admin does
 * not time out another admin), and a known founder (fail closed). The same
 * shape as the ban (`podeBanirEm`).
 */
export function podeSilenciarEm(estado: EstadoDePermissoes, actor: string, alvo: string): boolean {
  if (estado.fundador === null || alvo === estado.fundador || alvo === actor) return false
  if (!permissoesEm(estado, actor).includes("silenciar")) return false
  return alturaDe(estado, alvo) < alturaDe(estado, actor)
}

/** Whether a timeout heard now replaces the one held: the newest stamp wins. */
export function silencioVence(guardado: Pick<Silencio, "at"> | undefined, chegado: Pick<Silencio, "at">): boolean {
  return guardado === undefined || guardado.at < chegado.at
}

/** A timeout length this app accepts: more than nothing, at most `MUTE_MAX_MS`. */
export function duracaoDoSilencioValida(ms: number): boolean {
  return Number.isSafeInteger(ms) && ms > 0 && ms <= MUTE_MAX_MS
}

/**
 * The time a received event is judged at, for the timeout: the END of its
 * server minute. Using the end means a message written right after a timeout
 * ends is never dropped; a timeout can end up to one minute early. Without a
 * server minute (a report, a test), the receiving device's clock.
 */
export function instanteDoSilencio(minuto: number | undefined, agora: number): number {
  return minuto === undefined ? agora : minuto * 60_000 + 59_999
}

/** Whether this timeout holds at `instante`. A lifted one (`ate <= at`) never holds. */
export function silenciadoEm(silencio: Pick<Silencio, "ate" | "at"> | undefined, instante: number): boolean {
  return silencio !== undefined && silencio.ate > silencio.at && instante < silencio.ate
}

/**
 * Whether a timeout refuses this payload: a new message (not a nickname or an
 * account succession, which carry their own authority), an edit, or a
 * reaction. Deleting one's own message stays allowed, as on Discord.
 */
export function silencioRecusa(payload: { t: string } & Readonly<Record<string, unknown>>, author?: { address: string; moderates: boolean }): boolean {
  return mensagemPrecisaDeEscrita(payload, author) || payload.t === "edit" || payload.t === "reaction"
}

/**
 * The time a message counts at, for slow mode: its own `sentAt`, held inside
 * its server minute. The server minute bounds what a changed app can claim:
 * it can space its stamps inside one minute, so it gets at most one message
 * per step of slow mode, plus one, per minute. Without a server minute, the
 * stamp, never after the receiving device's clock.
 */
export function instanteDoModoLento(sentAt: number, minuto: number | undefined, agora: number): number {
  if (minuto === undefined) return Math.min(sentAt, agora)
  const inicio = minuto * 60_000
  return Math.min(Math.max(sentAt, inicio), inicio + 59_999)
}

/** Whether a message at `instante` comes too soon after the last one kept at `ultimo`. */
export function lentoDemais(ultimo: number | undefined, instante: number, segundos: number): boolean {
  if (ultimo === undefined || segundos <= 0) return false
  return instante - ultimo < segundos * 1000 - FOLGA_DO_MODO_LENTO_MS
}

/** A slow mode value this app accepts: whole seconds, from 0 to `SLOW_MODE_MAX_S`. */
export function modoLentoValido(segundos: number): boolean {
  return Number.isSafeInteger(segundos) && segundos >= 0 && segundos <= SLOW_MODE_MAX_S
}
