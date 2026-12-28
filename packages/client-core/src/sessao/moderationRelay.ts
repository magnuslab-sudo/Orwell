import type { VaultContents, StoredPayload } from "../vault.js"
import { competingStamp } from "./actStamps.js"

/*
  The bans, timeouts and slow mode of a community, for who arrives after them (H-3, 1.4.20).

  They were said once, live. Whoever joined later had none of them, and on that device a
  person in timeout still wrote and a banned one could be let back in. Now they travel as
  the rest of the state does: in the Welcome portrait, in the channel cofre and in the
  join cascade, each one signed by who did it. Whoever receives them asks whether the
  signer may do it (`Moderacao`), so an inviter cannot invent one.
*/

/** One act to pass on. `signed`: as its author signed it. Otherwise only someone who may do it now can say it. */
export interface ModerationFact {
  author: string
  seq: number
  payload: StoredPayload
  signed: boolean
}

/** At most this many bans and timeouts, newest first: they share the portrait with the rooms and the profiles. */
export const MODERATION_FACTS_MAX = 100

type Held = { at: number; por: string; ef?: number; order?: number; signed?: StoredPayload }

function fact(held: Held, rebuilt: StoredPayload): ModerationFact {
  return { author: held.por, seq: held.order ?? -1, payload: held.signed ?? rebuilt, signed: held.signed !== undefined }
}

/**
 * What this device holds: every ban and lifted ban, the timeouts that still run, the slow
 * mode of each room. A lifted ban goes too, so an older one never comes back through
 * someone who missed the lift.
 */
export function moderationFacts(contents: VaultContents, channel: string, rolesOf: (address: string) => string[], now: number): ModerationFact[] {
  const people: { when: number; fact: ModerationFact }[] = []
  const assign = (subject: string, more: Record<string, unknown>): StoredPayload => ({ t: "role.assign", subject, roles: rolesOf(subject), assignedAt: 0, ...more })
  for (const [subject, ban] of Object.entries(contents.banimentos?.[channel] ?? {})) {
    people.push({ when: competingStamp(ban), fact: fact(ban, assign(subject, { ban: { banned: ban.banned, at: ban.at } })) })
  }
  for (const [subject, mute] of Object.entries(contents.silenciados?.[channel] ?? {})) {
    if (mute.ate > now) people.push({ when: competingStamp(mute), fact: fact(mute, assign(subject, { mute: { until: mute.ate, at: mute.at } })) })
  }
  const facts = people
    .sort((a, b) => b.when - a.when)
    .slice(0, MODERATION_FACTS_MAX)
    .map((one) => one.fact)
  for (const [room, slow] of Object.entries(contents.modoLento?.[channel] ?? {})) {
    const held = contents.channelRooms[channel]?.[room]
    // Slow mode is said inside its room: without the room, or its signed declaration, there is nothing to say.
    if (!slow.signed && !held) continue
    const { pinned: _pins, autoria: _author, ...body } = (held?.payload ?? {}) as Record<string, unknown>
    facts.push(fact(slow, { ...body, t: "channel.meta", slow: slow.segundos, updatedAt: slow.at } as StoredPayload))
  }
  return facts
}

/** The kind of moderation act a payload carries, or null. */
export function moderationKind(payload: Readonly<Record<string, unknown>>): "ban" | "mute" | "slow" | null {
  if (payload["t"] === "role.assign") return payload["ban"] !== undefined ? "ban" : payload["mute"] !== undefined ? "mute" : null
  return payload["t"] === "channel.meta" && payload["slow"] !== undefined ? "slow" : null
}
