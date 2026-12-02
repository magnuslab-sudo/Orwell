import { z } from "zod"

/**
 * The wire shapes of the public room's events (1.4.0). A leaf module on purpose:
 * `wire.ts` reads these schemas, and `sala-publica.ts` reads the permissions
 * model, whose imports lead back to `wire.ts`. See `sala-publica.ts`.
 */

/** The body format version. An unknown version never verifies. */
export const VERSAO_DO_EVENTO_PUBLICO = 1

/**
 * The kinds of a signed body.
 *
 * - `payload`: a normal `Payload` (`p`), the same schema as inside MLS.
 * - `ban`: a moderation act (`alvo`, `banido`). Not a payload type on purpose:
 *   it never travels inside an MLS group, so it cannot make an old client deaf,
 *   and it cannot be confused with a `role.assign` that would rewrite roles.
 */
export const TIPOS_DE_CORPO = ["payload", "ban"] as const

const B64 = /^[A-Za-z0-9_-]+$/
const Chave32 = z.string().length(43).regex(B64)
const Assinatura64 = z.string().length(86).regex(B64)
/** An account address on the wire. The shape is checked by `verifyDeviceChain`. */
const Endereco = z.string().min(3).max(255)

/**
 * The signed body: what the device signs, and the only thing the signature covers.
 *
 * `p` stays a loose object here, and that is the point: the signature is checked
 * over the object EXACTLY as it travelled. A reader with an older payload schema
 * strips fields it does not know, and a signature over the stripped form would
 * not verify. The payload schema is applied after, and separately.
 */
export const CorpoPublico = z.object({
  v: z.literal(VERSAO_DO_EVENTO_PUBLICO),
  /** The room. A signed event cannot move to another room. */
  canal: z.string().min(1).max(255),
  /** The author's account. */
  autor: Endereco,
  /** The author's device key (base64url). It signs. */
  ap: Chave32,
  /**
   * A counter per device that only grows. The server refuses a body whose
   * counter is not above the last one it took from that device (`pub-repetido`):
   * a body can never be stored twice. The client uses the time in ms, bumped
   * by one when two bodies fall in the same ms.
   */
  n: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  /** When the author wrote it (ms). The server refuses a clock too far off (`pub-relogio`). */
  em: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  k: z.enum(TIPOS_DE_CORPO),
  /** With `k: "payload"`: the payload, as it travelled. */
  p: z.record(z.string(), z.unknown()).optional(),
  /** With `k: "ban"`: who. */
  alvo: Endereco.optional(),
  /** With `k: "ban"`: `true` bans, `false` lifts the ban. */
  banido: z.boolean().optional(),
})
export type CorpoPublico = z.infer<typeof CorpoPublico>

/**
 * A signed body as it travels from the author: the body, plus what lets anyone
 * check it without asking the server. `ck` is the account key the address is
 * a digest of, `cert` the account's signature over the device key (the device
 * chain), `as` the device's signature over the body.
 */
export const EventoPublicoAssinado = CorpoPublico.extend({
  ck: Chave32,
  cert: Assinatura64,
  as: Assinatura64,
})
export type EventoPublicoAssinado = z.infer<typeof EventoPublicoAssinado>

/**
 * A stored event, as the server serves it: the signed event, plus the `seq` the
 * server gave it and the server minute. An ephemeral event (`typing`) has no `seq`.
 */
export const EventoPublico = EventoPublicoAssinado.extend({
  seq: z.number().int().nonnegative().optional(),
  minuto: z.number().int().nonnegative().optional(),
})
export type EventoPublico = z.infer<typeof EventoPublico>

