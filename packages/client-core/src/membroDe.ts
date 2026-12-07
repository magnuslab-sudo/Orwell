/**
 * "Is this account in the channel?" in one place (1.4.7, U20).
 *
 * A channel is either an MLS group or the public room. The public room has no
 * MLS group: the server keeps its members, and this device knows it is in it
 * when `SalaPublica` covers the channel. Before 1.4.7 the session pasted the
 * check about twenty times, and six guards asked only for the MLS group, so a
 * member of the public room heard "not a member of this channel" from invite,
 * expel, claimFounder and the seat repairs.
 *
 * The private send paths (`#sendPayload`, `#enviarEmLote`, `#cifrarEEnviar`,
 * `#commitar`, `#reseat`) keep asking for the MLS group only: they encrypt to
 * the group, and the public room never reaches them (`send` routes it first).
 */

/** The text of the refusal when the account is not in the channel. */
export const ERRO_NAO_MEMBRO = "not a member of this channel"
/** `claimFounder` on the public room: the server records its founder (the first to join). */
export const ERRO_FUNDADOR_DA_SALA_PUBLICA = "the server records the founder of the public room"
/** A seat repair on the public room, which has no MLS group to seat anyone in. */
export const ERRO_SALA_PUBLICA_SEM_LUGARES = "the public room has no seats to repair"

/**
 * Posts, polls and comments on the public room (1.4.7, step 14). Its event kinds
 * hold no `post.*` (`TIPOS_DA_SALA_PUBLICA`), so the server refused each one; the
 * client now says why before it sends.
 */
export const ERRO_SALA_PUBLICA_SEM_PUBLICACOES = "the public room has no posts or polls"
/** A friend request, accept or decline on the public room: the `friend.*` kinds travel only in a direct. */
export const ERRO_SALA_PUBLICA_SEM_AMIZADE = "friend requests go in a direct conversation, not in the public room"

/** What the predicate reads. The session's `GuardaDosGrupos` and `SalaPublica` have both. */
export interface PortaDoMembro {
  temGrupo(canal: string): boolean
}
export interface SalaDoMembro {
  cobre(canal: string): boolean
}

/** In `canal`: its MLS group is here, or it is the public room this device is in. */
export function membroDe(canal: string, grupos: PortaDoMembro, sala: SalaDoMembro): boolean {
  return grupos.temGrupo(canal) || sala.cobre(canal)
}

/** The refusal for an account that is not in `channel`. */
export function naoMembro(channel: string): Error {
  return new Error(ERRO_NAO_MEMBRO, { cause: { channel } })
}

/** Refuse before sending when `canal` is the public room, which cannot carry the act. */
export function recusarNaSalaPublica(canal: string, sala: SalaDoMembro, motivo: string): void {
  if (sala.cobre(canal)) throw new Error(motivo, { cause: { channel: canal } })
}
