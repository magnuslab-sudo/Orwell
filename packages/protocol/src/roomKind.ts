/**
 * Voice rooms are voice only, text rooms text only (decision 3, 1.4.0).
 *
 * The interface part shipped in 1.3.39: a voice room draws no conversation and
 * no text box, and a text room offers no call. This file is the protocol part,
 * the one rule that the sender and every receiver apply in the same way:
 *
 *  - text in a voice room: a `message` that is writing (`mensagemPrecisaDeEscrita`),
 *    a `post`, or a `typing` line whose `room` is a voice room;
 *  - call signalling in a text room: `voice.join`, `voice.offer`, `voice.answer`,
 *    `voice.ice` and `voice.move` whose `room` is a text room, or the default
 *    room `""` of a community, which is the text room every community has.
 *
 * **What is not judged, and why.**
 *  - `edit`, `redact` and `reaction` carry no room: they point at a message. A
 *    message refused here never lands, so there is nothing to edit or react to;
 *    a message written in a voice room before the cut is kept and not drawn, so
 *    an edit of it is not drawn either. And a person must still be able to
 *    delete their own old line.
 *  - `voice.leave` and `voice.key`: leaving must always work (an old client that
 *    leaves a text room must not stay in everyone's roster), and the key has no
 *    room.
 *  - The presence question and the hang-up order (`SALA_DA_PERGUNTA`): a sentinel,
 *    never a room.
 *  - A nickname change or an account succession inside a `message`: system acts
 *    with their own authority check, not writing.
 *  - Direct conversations: one room, both uses, by nature. The caller decides
 *    that; this file does not know channel types.
 *
 * **Not a server rule.** The server does not see rooms (they are a label inside
 * the ciphertext). An altered client can still send; honest clients refuse to
 * send and drop on arrival. See `docs/THREAT-MODEL.md`.
 */
import { SALA_DA_PERGUNTA } from "./payload.js"
import type { RoomKind } from "./names.js"
import { mensagemPrecisaDeEscrita } from "./permissoes.js"

/**
 * The server minute from which the rule is judged on arrival.
 *
 * **One constant, set to the day 1.4.0 goes live, the same in every client
 * build**, like `PODER_DAS_VOTACOES_DESDE_MINUTO`. An event the server received
 * before this minute keeps its old reading on a device that reads it late: text
 * written in a voice room before the cut stays in the vault and is not drawn
 * (decision D8). From this minute on, it is dropped.
 *
 * Earlier than the release: a line a 1.3.x client writes in a voice room between
 * the cut and the deploy is kept on devices that read it then and dropped on a
 * 1.4.0 that reads it later. Nothing shows either way (the interface draws no
 * text in a voice room since 1.3.39). Later than the release: an altered client
 * has the gap.
 *
 * An event with no server minute (a report relayed by a member, an ephemeral
 * signal, our own send) is judged by this device's clock: after the cut, always.
 *
 * RELEASE DAY CONSTANT, set on launch day: 2026-12-04 21:30 UTC, the minute the
 * forced update applies (launch 2026-12-02 21:30 UTC + 48 h, with
 * `ENCLAVE_VERSAO_MINIMA_DESDE` and `ENCLAVE_SALA_COMUM_MLS_ATE`), the same in every
 * client build (release checklist in `docs/plans/2026-12-02-integracao-1.4.0-report.md`).
 */
export const ROOM_KINDS_SPLIT_SINCE_MINUTE = Date.UTC(2026, 11, 4, 21, 30) / 60_000

/**
 * Whether the rule is judged for an event the server received at `minute`.
 * `minute` absent: `now` decides. The same shape as `votacaoPedePoder`.
 */
export function roomKindRuleApplies(
  minute: number | undefined,
  now: number = Date.now(),
  since: number = ROOM_KINDS_SPLIT_SINCE_MINUTE,
): boolean {
  return (minute ?? Math.floor(now / 60_000)) >= since
}

/**
 * The server minute from which a poll outside a polls room (`layout: "polls"`)
 * is read as a plain message on arrival (polls only in polls rooms, 12/2026).
 *
 * The same shape as `ROOM_KINDS_SPLIT_SINCE_MINUTE`, judged by
 * `roomKindRuleApplies`. A poll the server received before this minute keeps
 * its card where it is, frozen: no vote after this minute counts (the
 * interface closes it here, `fechoForaDaSala`). From this minute on, a poll in
 * a text room, the default room or a direct conversation reads as its body,
 * which already writes the poll out in full. No data is lost either way: the
 * message stays in the vault, signed as it came.
 *
 * RELEASE DAY CONSTANT: set it to the minute the version that carries this rule
 * goes live, the same in every client build. Earlier: an older app's poll made
 * between this minute and the deploy shows as text on devices that read it
 * later. Later: an altered client has the gap.
 */
export const POLLS_ONLY_IN_POLLS_ROOMS_SINCE_MINUTE = Date.UTC(2026, 11, 8, 20, 0) / 60_000 // go-live of 1.4.9 (planned 2026-12-08 20:00 UTC)

/** The layout of a polls room (`channel.meta.layout`). */
export const POLLS_LAYOUT = "polls"

/** The payload kinds that are call signalling bound to a room. */
const VOICE_SIGNALS: ReadonlySet<string> = new Set(["voice.join", "voice.offer", "voice.answer", "voice.ice", "voice.move"])

/**
 * Which kind of room this payload needs, and in which room, or null when the
 * rule does not judge it (see the header for the list and the reasons).
 * `room` absent is the default room `""`.
 */
export function roomUseOf(payload: { t: string } & Readonly<Record<string, unknown>>): { kind: RoomKind; room: string } | null {
  const room = typeof payload["room"] === "string" ? payload["room"] : ""
  if (payload.t === "message") return mensagemPrecisaDeEscrita(payload) ? { kind: "text", room } : null
  if (payload.t === "post" || payload.t === "typing") return { kind: "text", room }
  if (VOICE_SIGNALS.has(payload.t)) return room === SALA_DA_PERGUNTA ? null : { kind: "voice", room }
  return null
}

/**
 * Whether a room of this kind takes this payload. `kind` unknown (the room
 * record has not arrived yet): yes. A message is never dropped on a guess; the
 * interface still draws no text in a room once it knows the room is for voice.
 */
export function roomAccepts(kind: RoomKind | undefined, payload: { t: string } & Readonly<Record<string, unknown>>): boolean {
  const use = roomUseOf(payload)
  if (use === null || kind === undefined) return true
  return use.kind === kind
}

/** The kind a stored `channel.meta` payload states. Absent or anything else: text, as the schema default. */
export function roomKindOf(payload: unknown): RoomKind {
  return (payload as { kind?: unknown } | null | undefined)?.kind === "voice" ? "voice" : "text"
}

/**
 * The kind a room keeps when a newer `channel.meta` replaces its record.
 *
 * **The kind is changed only by someone who may manage rooms** (`gerirsalas`).
 * `channel.meta` is accepted from any member (organizing the room never needed
 * authority on arrival), so before this a member with an altered client could
 * publish the voice room again as `text` with a newer stamp, and every honest
 * client would read text there. With this rule a statement without authority
 * still renames or moves the room as before, but the kind stays what was
 * stored. A room with nothing stored takes the kind it is declared with.
 */
export function roomKindToKeep(stored: unknown, incoming: unknown, incomingMayManageRooms: boolean): RoomKind {
  if (stored === undefined || incomingMayManageRooms) return roomKindOf(incoming)
  return roomKindOf(stored)
}
