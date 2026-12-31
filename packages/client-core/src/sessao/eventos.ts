import type { AvisoDeSuspensao, FonteDeMedia, FriendTie, Payload, UserAddress } from "@enclave/protocol"
import type { PairEvento } from "../emparelhar.js"
import type { AvisoDasSalas } from "../salasPrivadas.js"
import type { IrmaoNaChamada } from "../conta/aparelhos.js"
import type { SincroniaDoCanal } from "../sincronia/instantaneo.js"
import type { EventoDoVideo } from "../videos.js"
import type { StoredProfile } from "../vault.js"
import type { RegistoDeSucessao } from "../sucessao.js"
import type { EventoDoHistorico } from "../historico/historico.js"

/*
  The session's event and status types (D9 split, stage E1). Types only; moved
  from `session.ts` as they were, and re-exported by it.
*/

/**
 * The client's whole brain, with no platform dependencies.
 *
 * The same file runs in Electron's main process and in a browser tab. That is
 * only possible because every primitive it needs — WebSocket, WebCrypto,
 * TextEncoder — is standard in both, and because the vault's platform-specific
 * parts sit behind `VaultBackend`.
 *
 * On desktop this runs in the main process, so the renderer never holds a key.
 * In the browser there is no such separation available: the page holds the keys,
 * because there is nowhere else to put them. `docs/THREAT-MODEL.md` says so.
 */

export interface ReceivedMessage {
  channel: string
  seq: number
  sender: UserAddress
  payload: Payload
  /**
   * A line copied into a private room or out of one (1.4.0) that its author's client never
   * signed: who copied it. The screen says "copied by" this person, never the author's own words.
   */
  copiadaPor?: string
  /**
   * The message just arrived, in a live frame from the server (3/11/2026).
   *
   * Absent from recovery on reconnect, in telemetry and in mine. The interface reads this for the sound of channel messages: the history that arrives on app open is not a new message, and cannot play thirty times.
   */
  aoVivo?: true
  /**
   * Roles this account just got in this message (a live, accepted `role.assign`
   * to us, 12/11/2026). Only the added ones: none for a removal, none for a
   * republished list, none in recovery. With the name and colour known now. The
   * interface turns it into one notice, however many roles.
   */
  cargosNovos?: { role: string; nome?: string; cor?: string }[]
}

export type ConnectionState = "offline" | "connecting" | "online" | "reconnecting"

/**
 * Where a status belongs, decided at the source.
 *
 * A toast is an INTERRUPTION, and interrupting is only justified by something
 * the person just asked for or an error they can act on. Everything else —
 * restores, epochs, automatic entries into channels, silent repairs — is
 * mechanics, and mechanics belong in the diagnostic log, not in front of
 * somebody's eyes. Absent (older hosts) the interface falls back to severity.
 */
export type StatusRoute = "toast" | "notice" | "log"

/** A stable, machine-readable name for a status, for coalescing and the log. */
export type StatusCode =
  /** A-085: the common room card is over the schema cap and was not sent. For the log; the `detail` has the size. */
  | "cartao-grande"
  /** 1.4.9: someone came in by an invite link this device does not accept (layer 2); being removed. For the log. */
  | "invite-link-intruder"
  /**
   * The common room held a message of a new account (1.3.26): one message every
   * N seconds there. The `detail` is N. The message goes out by itself.
   */
  | "new-account-slow"
  /** A new-account rule refused a send (1.3.26). The `detail` is the error key. */
  | "new-account-refused"
  /** The common room is at its ceiling of joins per hour, and this account waits in the queue (1.3.26). The `detail` is the place. */
  | "common-room-queued"
  /** This account is in its first 24 hours (1.3.26): "Some features open in 24 h". Once per session. */
  | "new-account"
  /** An admin removed the channel (`space.removed`). The `detail` carries the name after the key. */
  | "channel-deleted"
  /** The vault identity is before the server's account cutoff. */
  | "identity-obsolete"
  /** The server does not know our slot on this channel. See `channel.rejected`. */
  | "channel-orphaned"
  | "channel-no-seat"
  | "handshake-failed"
  | "channels-unreadable"
  | "channel-forked"
  /** The rooms and feeds started again (20/11/2026): the interface says it by this code. */
  | "channels-reset"
  /** The server restarted and the old rooms are gone (20/11/2026): the interface says it by this code. */
  | "server-restarted"
  /** Phase 1g: someone who missed the live stream premiere did not receive the Welcome in time and created the group. */
  | "directa-sem-estreia"
  | "catchup-failed"
  // An attachment request failed because of a fault, not because nobody has it (1.3.7). Log only.
  | "anexo-pedido-falhou"
  | "event-failed"
  | "keypackages-failed"
  | "invite-sent"
  | "invite-not-mine"
  | "invite-rejected"
  | "member-joined"
  | "channel-deaf"
  | "channel-joined"
  | "channel-readopted"
  | "channel-removed"
  | "welcome-dead"
  /** A seat request stopped: past its deadline with nobody answering, or the account left the channel (fix of 30/11/2026). Logging only. */
  | "seat-request-expired"
  /** Phase 1 of 1.1: the snapshot of the Welcome applied (with the count of what joined and what declined), unreadable or failed. Logging only. */
  | "retrato-aplicado"
  | "retrato-ilegivel"
  | "retrato-falhou"
  /** 1.3.44 (P-10): the channel cofre read and applied (with the count), failed, or a write that did not go. Logging only. */
  | "cofre-aplicado"
  | "cofre-falhou"
  | "cofre-do-canal"
  | "server-error"
  /** A vault recording failed. See `#falhaAoGravar`. */
  | "persist-failed"
  /** A frame ahead of our epoch: missing a commit. See `BuracoDeEpoca`. */
  | "epoch-gap"
  /** An epoch gap that turned out to be garbage: the channel stayed on our branch after it. */
  | "epoch-garbage"
  | "seat-anchor-reset"
  /**
   * An event that the anchor passed WITHOUT BEING ABLE TO READ, with us having a place in the channel.
   *
   * The missing name. This was a silent discard, and it lasted months because it was silent.
   * Brings the channel, `seq` and the connection count, and DOES NOT enter the deafness counter. See `#anotarLacuna`.
   */
  | "epoca-saltada"
  /**
   * The gate hit the cap and the held batch was discarded. See `#reterAoVivo`.
   *
   * Not a loss: the anchor never ran over a held frame, so the recovery that follows
   * asks the server for it again and reads it in order. It is in the log for the day
   * someone asks why a busy channel requested the same page twice.
   */
  | "portao-no-tecto"
  /** The server rejected our commit because the epoch has already passed. See `#commitar`. */
  | "commit-rejected"
  /** Our commit got no verdict within the timeout. See `#publicarCommit`. */
  | "commit-unconfirmed"
  /** The server rejected our sends for rate limiting; the sends wait and retry. See `#aoRecusaPorRitmo`. */
  | "send-rate-limited"
  /** The server refused one of our messages: its epoch is too far behind the channel (A-044). Log only. */
  | "send-stale-epoch"
  /** The server rejected one of our cards because it is from an epoch that has already passed. */
  | "groupinfo-rejected"
  /** A card entry brought the old leaf of this device. See `joinChannelExternally`. */
  | "rejoin-resync"
  /** Adding or removing someone's place failed, on a path with no one waiting. */
  | "reseat-failed"
  /** A `keypackage.low` ignored: nudges already made this device mint `CHAVES_POR_HORA_POR_AVISO` keys in the last hour. */
  | "keypackage-cap"
  /** The server requires a guarantee that this connection did not advertise. Never on an up-to-date client. */
  | "update-required"
  /** The server served a device manifest that does not close. See `deviceManifestOf`. */
  | "manifest-invalid"
  /** The server served a device manifest with version below the one already seen. See `deviceManifestOf`. */
  | "manifest-rollback"
  /** An invite key that does not verify (chain, count, or outside the manifest) was discarded before the commit. See `#pacotesAdmissiveis`. */
  | "keypackage-invalid"
  /** Private rooms (1.4.0): a refused `filho.meta`, a dropped or held write, a seat that waits. See `salasPrivadas.ts`. */
  | AvisoDasSalas
  /** The profile repair round did not publish to all channels, so it was NOT considered complete. See `publishProfile`. */
  | "profile-repair-pending"
  /**
   * Someone who had asked us for friendship withdrew the request (`friend.decline` with
   * `withdrawn`). Live only, with `actor` and `channel`: the cue for the UI to remove the request from the badge. Not a notification. See `#onFriendPayload`.
   */
  | "friend-withdrawn"
  /** The server rejected this device, or a `device.revoke` arrived with it: the account removed it on another device. The session disconnects. */
  | "device-revoked"
  /** A `device.revoke` that does not match the account key of who sent it. See `lerRevogacao`. */
  | "device-revoke-invalid"
  /** A message in a read-only room from someone who may not write there, dropped (12/11/2026). */
  | "read-only-dropped"
  /** A message from someone timed out in this community, dropped (1.4.11). See `sessao/moderacao.ts`. */
  | "muted-dropped"
  /** A message that came too soon in a room with slow mode, dropped (1.4.11). See `sessao/moderacao.ts`. */
  | "slow-mode-dropped"
  /** The server refused this app as older than its minimum version (`versao-antiga`, 1.4.0 launch). The app shows the update screen. */
  | "app-out-of-date"
  /** The public common room (1.4.0): this account was banned from it. Toast. See `salaPublica.ts`. */
  | "public-room-banned"
  /** The public common room refused a frame. Log only. */
  | "public-room-refused"
  /** The public common room served an event that did not verify; dropped. Log only. */
  | "public-room-invalid-event"
  /**
   * The founder's device could not move the rooms, categories or roles of the
   * MLS common room into the public room (1.4.1). It tries again by itself; the
   * `detail` has the reason. Toast, on the founder's device only.
   */
  | "public-room-migration-failed"
  /** Text in a voice room or call signalling in a text room, dropped from the cut minute on (1.4.0). See `RoomKindRule`. */
  | "wrong-kind-dropped"
  /** Stored messages hidden from the screen: their author may not write in that read-only room (1.3.38). */
  | "read-only-hidden"
  /** A poll from someone without `votacoes` (1.3.21), read as a plain message. See `#votacaoSemPoder`. */
  | "poll-without-power"
  /** A poll outside a polls room (12/2026), read as a plain message. See `RoomKindRule.pollOutOfPlace`. */
  | "poll-outside-polls-room"
  | "act-refused"
  /** A link entry request from a device outside the account's manifest, or revoked. See `#admit`. */
  | "device-not-in-account"
  | "invite-not-allowed"
  | "invite-admit-failed"
  /** This device is not in the manifest and the account is at the limit: not adding it. See `#garantirManifesto`. */
  | "manifest-full"
  /** A group with the name of the account's channel that has leaves from another account, or from devices that account does not declare. Rejected. See `#confiarNoCanalDaConta`. */
  | "account-channel-foreign"
  /** A Welcome nobody with a say in the channel signed; never opened. Log only. See `welcomeGuard.ts`. */
  | "welcome-refused"
  /** A Welcome for a channel this device still holds, with nothing that explains it yet. Log only. */
  | "welcome-held"
  /** A deaf channel took a new seat from an account this device did not know there. Toast, with `actor`. */
  | "channel-seat-from-unknown"
  /** A report arrived in a channel this account created. The channel only: nothing from who reported. See `recolherDenuncias`. */
  | "denuncia-recebida"
  /** The decision on a report this account made arrived (article 16, section 5 of the DSA). The `decision` only: not the number or the facts. See `recolherDenuncias`. */
  | "denuncia-decidida"
  /** Periodic reading of the report inbox failed. Error message only, never content. See `#armarCaixa`. */
  | "denuncia-caixa-falhou"
  /** The server suspended this account (reports, section 8). Comes with the `notice` when read. The session disconnects. */
  | "account-suspended"
  /** A device paired before 1.3.16 received the account private key from a sibling. See `chaveDaConta.ts`. */
  | "account-key-received"
  /**
   * A device key showed up in this account's manifest that this device did not
   * pair and had not seen (1.3.26): someone added a device, maybe with the account
   * file. `detail` is "deviceKey|addedAt" (seconds). The interface puts it in the
   * bell with "Remove". See `#notarAparelhosDaConta`.
   */
  | "device-new"
  /** The account password changed on another device, and this vault now opens with the new one (1.3.26). */
  | "account-password-changed"

export type SessionEvents = {
  message: ReceivedMessage
  epoch: { channel: string; epoch: string }
  /**
   * The list `membrosVisiveis` gives for this channel changed without an epoch:
   * the server roster arrived, and an account the tree still has is gone (P7).
   * The interface reads the members again, as on `epoch`.
   */
  members: { channel: string }
  status: {
    detail: string
    level?: "info" | "error"
    /** What happened, independent of the wording. */
    code?: StatusCode
    /** Where it belongs. Omitted means "decide by severity". */
    route?: StatusRoute
    /** The channel it concerns, when it concerns one. */
    channel?: string
    /** The person it concerns, when it concerns one. */
    actor?: string
    /** In `account-suspended` only: the suspension notice, read from the server. */
    aviso?: AvisoDeSuspensao
    /** In `denuncia-decidida` only: the decision, and nothing else. */
    decisao?: "suspensa" | "sem-accao" | "escondida"
    /**
     * In `device-revoked` only (1.3.16): the server sent the signed manifest that
     * removed this device, and it holds (`provaDeRemocao`). The interface signs
     * out and erases this device's vault.
     */
    removido?: true
    /**
     * In `device-revoked` only (1.3.20): the server says this device was never in
     * the account's manifest (`pairingUnfinished`, N-01). Its pairing did not
     * finish; the interface says so, and locks as for a removal.
     */
    emparelhamentoPorAcabar?: true
    /**
     * In `device-revoked` with `removido` only (1.4.0): a new device took this
     * device's place, added at this time (Unix seconds). The gate says so.
     */
    substituidoEm?: number
  }
  connection: { state: ConnectionState; detail?: string }
  channels: { channels: string[] }
  /** Voice signalling, surfaced for the call layer to consume. */
  voice: {
    channel: string
    from: UserAddress
    payload: Payload
    /**
     * The signal came from ANOTHER device of this account (1.4.0, decision 2):
     * which one, with its name from the account state. The call uses it to keep
     * one call per account on the mesh path too, and to name the device.
     */
    aparelho?: IrmaoNaChamada
  }
  /**
   * Someone is typing. Live, and live only.
   *
   * Its own event for the same reason voice signaling has its own: this is not something
   * that was said, it is something that is happening, and passing it through `message`
   * would put it in the conversation thread and in the vault. See `#applyEvent`,
   * where it is cut before reaching either.
   *
   * `until` is the deadline the sender claims. The reader clears the indicator
   * when it passes, without waiting for an end that may never come.
   */
  typing: { channel: string; from: UserAddress; room: string; until: number }
  /**
   * A buzz. Live, and live only.
   *
   * Its own event for the same reason the typing event is: a buzz is not something
   * said. If it traveled by `message`, it would stay in the vault and shake the
   * screen again for anyone who opened the conversation the next day, once for each buzz
   * that had stayed there.
   */
  buzz: { channel: string; from: UserAddress; at: number }
  /** Someone sharing a channel with us connected or disconnected. */
  presence: { address: UserAddress; online: boolean }
  /** The channels catching up now (12/11/2026). The box says so. See `Session.aRecuperar`. */
  recuperacao: { canais: string[] }
  /**
   * The channels this device cannot read for a minute or more (1.3.25, P5).
   * The room says so, and what is written there waits. See `surdezAvisada`.
   */
  surdez: { canais: string[] }
  /**
   * The echo of our conversation message came back with the server `seq`
   * (ordem-resposta, 20/11/2026). Our send enters the screen with `seq` -1; this
   * gives that line its `seq`, so the screen orders it the way the vault does.
   * For `t: "message"` entries with an `id`, and since 1.4.17 for a person's
   * edit and delete too: the outbox drops its record by this id.
   */
  /** `hora`: the server's time, when this device's clock was wrong (`horaDoServidor`). */
  eco: { channel: string; id: string; seq: number; hora?: number }
  /** The server's echo of our reaction, which has no id (1.4.17). The outbox drops its record. */
  ecoDaReaccao: { channel: string; target: string; emoji: string; remove: boolean; seq: number }
  /**
   * The pairing of a device, step by step. See `emparelhar.ts`.
   *
   * One event with `phase` instead of five events, so the UI has a single place to listen
   * and the compiler forces handling each phase.
   */
  pair: PairEvento
  /**
   * Read marks changed: by `marcarLido` on this device, or by a sibling device
   * via the account channel. Carries the full map, like `lidas()`.
   */
  lidas: { lidas: Readonly<Record<string, number>> }
  /** Preferences changed, here or on a sibling device. Carries the full map, like `preferencias()`. */
  preferencias: { preferencias: Readonly<Record<string, string>> }
  /** The person's archive changed, here or on a sibling device. Carries the full map, like `arquivo()`. */
  arquivo: { arquivo: Readonly<Record<string, number>> }
  /**
   * A sibling device blocked or unblocked someone (account channel).
   *
   * Only what comes from outside: what we do here, whoever called `block` already knows.
   * The cue for the UI to reread `blocked()`.
   */
  bloqueio: { address: string; bloqueado: boolean }
  /**
   * The sync state of a channel changed (S5): snapshot arriving, repair starting or ending,
   * new comparison. Carries the state of that channel; the full list is read from `estadoDaSincronia()`.
   */
  sincronia: SincroniaDoCanal
  /**
   * The video of a publication: sending or receiving (piece by piece), ready,
   * canceled or failed. By the SHA-256 hash of the video. See `videos.ts`.
   */
  video: EventoDoVideo
  /**
   * A media item in this device's store changed (design §4 and §8): the blob
   * was stored, left through the ceiling, the write failed (`erro`: Erro 520 or
   * 521), or it arrived from another device or a member after a `trazerMedia`.
   */
  media: EventoDeMedia
  /**
   * O que o SFU diz sem ninguém lhe ter perguntado nada.
   *
   * Warnings only, never responses: a response belongs to whoever made the request
   * and arrives there, matched by tag. This is the other half, the streams that appear
   * and disappear in the call because of someone else's action, that nobody asked for
   * and that everyone needs to know about.
   */
  sfu: SfuAviso
  /**
   * Friendship bonds changed: a friendship event entered the vault (live,
   * recovered, or sent by us) or the echo of our send gave it a `seq` and
   * reordered things. Returns the full list, like `friendTies()`.
   *
   * Exists so the interface stops folding friendships on its own. The fold ran
   * over the limited and unordered list of visible messages, and on a cross
   * request it read the accept before the other's request: the bell showed
   * "pending" next to the "accept" that came from here (phase 1d). One fold
   * only, from the core, in server order.
   */
  amizades: { ties: FriendTie[] }
  /**
   * The account profile changed from a peer device (phase 1e): it came via the
   * account channel and was newer. Returns the full profile, like `profile`.
   * Whoever called `updateProfile` already knows what changed here.
   */
  perfil: { profile: StoredProfile }
  /**
   * The directory gained profiles from other people via a peer device (account
   * channel): newer versions than what we had. Signals the interface to re-read
   * `directorySnapshot()`; profiles that come directly from those people arrive
   * via `message`, as always.
   */
  perfis: { enderecos: string[] }
  /**
   * An account that this one knew became another (phase 8.2, "Merge accounts"),
   * or this account replied to a succession. Returns the full map, like
   * `sucessoes()`. See `sucessao.ts`.
   */
  sucessoes: { sucessoes: Record<string, RegistoDeSucessao> }
  /**
   * History arriving from a peer device (1.0 "Arca"): the progress, and the
   * channels whose vault history changed (the interface re-reads them). See
   * `historico/historico.ts`.
   */
  historico: EventoDoHistorico
}

/** An alert from the SFU, of those that arrive without a request. See the `sfu` event. */
export type SfuAviso =
  /** The accounts the server has in this call (1.4.20). See `sfu.scope.roster`. */
  | { t: "scope.roster"; channel: string; scope: string; addresses: UserAddress[] }
  | {
      t: "producer.new"
      channel: string
      scope: string
      producer: string
      kind: "audio" | "video"
      /**
       * Whose stream it is, by ADDRESS.
       *
       * The server does not read the MLS tree and will never know the leaf index;
       * the client learns who is in the call by their encrypted roster, and it
       * is the client's job to match address to leaf, which is where the
       * information exists.
       */
      address: UserAddress
      /**
       * Microphone, camera, or screen, what the producer declared.
       *
       * Absent against a server before video, and the absence is read from the
       * `kind`: it prevents a new client from not knowing what to do with a
       * stream from a server that still only forwards voice.
       */
      fonte?: FonteDeMedia
    }
  | { t: "producer.closed"; channel: string; scope: string; producer: string }
  /**
   * The server closed our call here: the account joined a call on another
   * device (1.3.25). `mesmaChamada` when it joined this same call. See
   * `sfu.scope.closed` in the protocol.
   */
  | { t: "scope.closed"; channel: string; scope: string; mesmaChamada: boolean }

/** A media item in the store changed. See the `media` event. */
export interface EventoDeMedia {
  sha: string
  estado: "guardado" | "saiu" | "falhou" | "chegou"
  /** Only on "falhou". */
  erro?: "media store is full" | "media store failed"
}
