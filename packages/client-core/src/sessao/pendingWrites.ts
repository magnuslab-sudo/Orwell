/*
  What the session heard and has not written to the vault yet, one queue per kind.

  Buffered so that one vault write serves many events. Who adds and who drains is the
  session (`#recordPayload`, `#drainRecords`); the rules on what counts are not here.
*/
import type { RegistoDeApelido } from "../apelidos.js"
import type { PropostaDeFixadas } from "../fixadas.js"
import type { SucessaoRecebida } from "../sucessao.js"
import type { PerfilQueChega, StoredChatMessage } from "../vault.js"
import type { AutoridadePendente, AutoriaDoPerfilPendente, CargoPendente } from "./gravarAutoridade.js"

/** Our own profile heard from another device of the account. `semBytesDoRetrato`: it had a portrait whose bytes did not come. */
export type PerfilProprioQueChega = PerfilQueChega & { semBytesDoRetrato?: true }

export class PendingWrites {
  /**
   * Chat-visible payloads waiting for the next vault write.
   *
   * Buffered rather than written so persistence piggybacks on writes that were
   * happening anyway: `#rememberSeq` for received events (one write per live
   * event, one per backfill page) and `flush()` for our own sends.
   */
  history: { channel: string; entry: StoredChatMessage }[] = []
  directory: { address: string; at: number; payload: StoredChatMessage["payload"] }[] = []
  /**
   * Who founded each channel, and who they named.
   *
   * The founder is the sender of the FIRST `room.created` of the channel,    * authenticated by MLS, so nobody can claim to be founder of someone else's
   * channel. The first, not the last, or they could publish another to take
   * the channel.
   *
   * Roles are applied by each client, not imposed by anyone. They work against
   * mistake and against the server; against a member who changes their own
   * client, they don't, that member writes anyway, and the only real barrier
   * stays being membership in the group. It's stated in the threat model and
   * must stay stated in anything the interface promises.
   */
  authority: AutoridadePendente[] = []
  /** The authorships of profiles per channel, waiting for the next write. See `autoriasDosPerfis` in vault. */
  profileAuthorships: AutoriaDoPerfilPendente[] = []
  /**
   * Roles defined waiting for the next write.
   *
   * Like rooms, and for the same reason: we care about the newest definition,
   * not the series, and a role must be on screen before the connection opens.
   */
  roleDefs: CargoPendente[] = []
  /**
   * Rooms waiting for the next write.
   *
   * `podeFixar` is the only authority guard for this queue, and it travels
   * here because this is where we still know WHO sent it: the write won't know.
   * See `#recordPayload`, where it's decided, and `#drainRecords`, where it's
   * enforced.
   */
  rooms: {
    channel: string
    room: string
    at: number
    seq: number
    por: string
    payload: StoredChatMessage["payload"]
    podeFixar: boolean
    /**
     * The pin list this record proposes, with its own stamp (12/11/2026): from a
     * sender with `fixar`, or signed by one (`pinnedProof`). Absent: it says nothing
     * about pins. See `#fixadasPropostas`.
     */
    fixadas?: PropostaDeFixadas
    /** Whether the `perms` that arrives can be written (1.2). See `#podeSobreporDe`. */
    podeSobrepor: boolean
    /** Who said it may arrange the room (`ReceiverAuthority.mayArrange`), or it may fill an empty one (`mayFill`). */
    aut: boolean
    fill: boolean
    ef?: number
    podeMover: boolean // a change of `category`: `gerirsalas` in the old and the new one (1.4.8)
  }[] = []
  /** Pins whose message was deleted, waiting for the drain. See `fixadasApagadas`. */
  deletedPins: { channel: string; id: string; at: number }[] = []
  categories: {
    channel: string
    category: string
    at: number
    seq: number
    por: string
    payload: StoredChatMessage["payload"]
    podeSobrepor: boolean
    aut: boolean
    ef?: number
  }[] = []
  /** Channel presentations waiting for the next write. See `spaceMeta`. */
  spaceMeta: { channel: string; at: number; seq: number; por: string; payload: StoredChatMessage["payload"]; aut: boolean; ef?: number }[] = []
  /** Openings-from-a-member waiting for the next vault write. */
  transmitters: { channel: string; address: string }[] = []
  /** Shown friend lists waiting for the next write. See `friends.shown`. */
  shownFriends: { author: string; shown: string[]; updatedAt: number }[] = []
  /** Nicknames already judged, waiting for the next write (phase 3). See `apelidos.ts`. */
  nicknames: ({ channel: string; subject: string } & RegistoDeApelido)[] = []
  /** Account successions already judged, waiting for the next write (phase 8.2). See `sucessao.ts`. */
  successions: SucessaoRecebida[] = []
  /** Our own profiles from other devices, heard in a channel, for the next batch write. See `#perfilProprioQueChega`. */
  ownProfiles: PerfilProprioQueChega[] = []
}
