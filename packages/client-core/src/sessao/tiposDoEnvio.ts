import type { Payload } from "@enclave/protocol"

/*
  The send pipeline's types and small rules (D9 split, stage E5a, 1.3.42): moved
  from `session.ts` as they were, ahead of the `Envio` module (stage E5) that
  will own them.
*/

/**
 * How long a voice signal is worth retrying after it was sent.
 *
 * A `voice.join` retried a minute later would add to the room someone who had
 * already left (phantom presence), and a late `voice.move` arrived after the
 * next one and moved the person to the wrong room (S6 revision). Five seconds is
 * the delay of a rejection with the cap nearly free; above that the signal is
 * already stale.
 */
export const VOZ_REPETE_ATE_MS = 5_000

/**
 * How old a `voice.move` read by catch-up may be and still be obeyed (A-014).
 *
 * Catch-up applies frames in channel order, so a later move still lands after
 * an earlier one. Twenty seconds covers a catch-up that fetches a move sent
 * while it ran. A move older than that is history, not an order.
 */
export const MOVER_RECENTE_MS = 20_000

/**
 * How long a live `voice.move` may wait at the channel gate and still count as
 * live (A-120). The same five seconds as `VOZ_REPETE_ATE_MS`: past that a voice
 * signal is stale, and the move must pass `MOVER_RECENTE_MS` by its own `at`.
 */
export const VOZ_RETIDA_ATE_MS = 5_000

/**
 * A send worth retrying after a rate rejection. Live write signal and buzz are
 * not: a minute later they mean nothing. Channel exit is not either: the caller
 * waits for the receipt of the `ref` that exited.
 *
 * Voice only while fresh (`VOZ_REPETE_ATE_MS`, by the signal's own `at`); voice
 * with no `at` (offer, answer, ICE, key) never: negotiation already moved on
 * without it, and the next attempt will use it. Checked when storing and again
 * before retrying, because the wait can be long.
 */
export function repeteSeRecusado(payload: Payload, agora = Date.now()): boolean {
  // The exit and the tombstone of a channel: the person waits for the receipt and is told when it does not come (H-4).
  if (payload.t === "buzz" || payload.t === "member.left" || payload.t === "space.removed") return false
  if (payload.t === "typing") return (payload as { until?: number }).until === 0
  if (payload.t.startsWith("voice.")) {
    const at = (payload as { at?: unknown }).at
    return typeof at === "number" && agora - at < VOZ_REPETE_ATE_MS
  }
  return true
}

/**
 * A move or a disconnect: an order to another person's call (A-070).
 *
 * It waits for the server echo, like the ledger, so the mover is told "moved"
 * only when the server took the order. Refused for rate, it goes again at the
 * front of the channel queue with a new `at`, until `PRAZO_DA_ORDEM_DE_VOZ_MS`.
 */
export function eOrdemDeVoz(payload: Payload): boolean {
  return payload.t === "voice.move"
}

/** The error of a voice order the server did not take in time. See `PRAZO_DA_ORDEM_DE_VOZ_MS`. */
export const ERRO_ORDEM_DE_VOZ_SEM_LUGAR = "the server was too busy to take the voice order"

/** The server rejected the send because the account hit the per-minute cap. It was not stored. */
export class EnvioRecusadoPorRitmo extends Error {
  constructor(readonly esperaMs: number) {
    super(`o servidor recusou o envio por ritmo; há lugar daqui a ${esperaMs} ms`)
  }
}

export class EpocaVelhaNoServidor extends Error {
  constructor(readonly epoca: number | undefined) {
    super("o servidor recusou: a epoch deste envio já passou")
  }
}

/**
 * The server's two buckets (S6): messages, and commits with Welcomes. Each has
 * its own pause and slow mode, so an expulsion does not wait for synchronization.
 * See `#ritmo`.
 */
export type BaldeDeEnvio = "envios" | "handshake"

/** What a send put on the wire, and how we know if it went through. */
export interface Enviado {
  ref: string
  /** Only the log waits for the echo. */
  recibo: Promise<number> | null
  marca: string | null
  /**
   * Only the log: the retry if the receipt fails due to rate. Resolves when the
   * retry goes out (with its `Enviado`), and rejects when we give up.
   */
  repeticao: Promise<Enviado> | null
}

/**
 * A send that retries if the server rejects it due to rate (S6).
 *
 * `ordem` is the position the author stated it in, and does not change on
 * retries: retries from a channel go out in that order, ahead of what has not
 * yet gone out. Without this, two edits in a row with the first rejected would
 * leave the first on top (higher `seq`), for everyone.
 *
 * `vida` is the session that stated it: a retry from another account never goes out.
 */
export type Reenviavel = {
  channel: string
  ordem: number
  /** When it was first rejected; `null` while it has not been. See `PRAZO_DOS_REENVIOS_MS`. */
  primeiraRecusa: number | null
  vida: number
  /** Already refused once for a stale epoch and sent again (A-044): a second such refusal is final. */
  atrasada?: boolean
  /**
   * It waited when its connection dropped (1.4.21). The outbox sends its own acts on the next
   * connection: one of those with this mark leaves the queue, or it would go out twice.
   */
  deAntes?: true
} & (
  | { tipo: "payload"; payload: Payload; livro: { resolver: (enviado: Enviado) => void; rejeitar: (erro: Error) => void } | null }
  | { tipo: "welcome"; welcome: { bytes: Uint8Array; recipient: string; device?: string } }
)

/** Puts a send back in its channel's queue, in the order it was first sent. */
export function porNaFila(filas: Map<string, Reenviavel[]>, entrada: Reenviavel): Reenviavel[] {
  const fila = filas.get(entrada.channel) ?? []
  const lugar = fila.findIndex((outra) => outra.ordem > entrada.ordem)
  if (lugar < 0) fila.push(entrada)
  else fila.splice(lugar, 0, entrada)
  filas.set(entrada.channel, fila)
  return fila
}

/** The turn of a send in slow mode: what tells it it went out, or that it never made it. */
export interface VezDeEnvio {
  /** The message went out with this `ref`. `comEco`: the server echoes it back to the sender (the Welcome does not). */
  saiu(ref: string, comEco: boolean): void
  /** It did not go out: the turn passes to the next one. */
  largar(): void
}

export const VEZ_LIVRE: VezDeEnvio = { saiu: () => {}, largar: () => {} }

/** Waiting for a send to be written to the batch. See `Session.#enviarEmLote`. */
export interface BarreiraDoLote {
  chegou: () => void
  passar: Promise<void>
}

/** A send in flight from a bucket in slow mode. See `Session.#ritmo`. */
export interface EmVoo {
  /** `null` until the message goes out. */
  ref: string | null
  libertada: Promise<void>
  libertar: () => void
  relogio: ReturnType<typeof setTimeout> | undefined
}
