import { presencasVivas } from "./presenca.js"

/**
 * The key of a voice room: channel and room, with a separator that appears in
 * neither. Two voice rooms are two calls.
 *
 * Lives here, not in the shell, so whoever writes the key and whoever reads it use
 * literally the same function. Two copies of the same separator is one copy too many.
 */
export function chaveDaSala(channel: string, room: string): string {
  return `${channel}\u0000${room}`
}

/**
 * What voice room in a channel is running a call.
 *
 * Exists because of a bug with a concrete symptom: the "X is on a call" banner
 * had a button that entered the CHANNEL, not the ROOM. Whoever tapped fell into a
 * parallel, empty call while others kept talking in the voice room. From outside
 * it looked like the app created two rooms: one in the list, one on top.
 *
 * @returns the room, `""` when the call is from the channel (direct chat, no
 * rooms), and `null` when there is no call.
 */
export function salaDaChamadaDe(
  channel: string | null,
  ehDirecta: boolean,
  ringing: ReadonlyMap<string, Map<string, number>>,
  vozPorSala: ReadonlyMap<string, Map<string, number>>,
  agora: number,
  salaAfk: string | null = null,
): string | null {
  if (!channel) return null
  // In a direct chat there are no rooms to search: either there is a call or there is not.
  if (ehDirecta) return (ringing.get(channel)?.size ?? 0) > 0 ? "" : null

  const prefixo = chaveDaSala(channel, "")
  for (const [chave, quem] of vozPorSala) {
    if (!chave.startsWith(prefixo)) continue
    // The AFK room is not a call: "Join" never leads there.
    if (salaAfk !== null && chave === chaveDaSala(channel, salaAfk)) continue
    // Stale presences do not count: they would send someone into a room that already
    // emptied, the same loneliness by another road.
    if (presencasVivas(quem, agora).size > 0) return chave.slice(prefixo.length)
  }
  return null
}

/**
 * The voice room of a channel where there is a call, only when there is one and
 * not more.
 *
 * The strict sister of the one above, and the difference is the whole reason to
 * exist: that one returns the FIRST it finds, because whoever calls it knows they
 * want to enter a call and any room beats the channel. This answers a navigation
 * question: "take me to the room". With two calls running in the same channel
 * there is no "the room": picking one would be picking for the reader.
 *
 * Read from outside the open channel, for the line of any channel in the sidebar.
 *
 * @returns the room, or `null` when there is no call or there is more than one.
 */
export function salaUnicaDaChamadaDe(
  channel: string,
  vozPorSala: ReadonlyMap<string, Map<string, number>>,
  agora: number,
  salaAfk: string | null = null,
): string | null {
  const prefixo = chaveDaSala(channel, "")
  let achada: string | null = null
  for (const [chave, quem] of vozPorSala) {
    if (!chave.startsWith(prefixo)) continue
    if (salaAfk !== null && chave === chaveDaSala(channel, salaAfk)) continue
    if (presencasVivas(quem, agora).size === 0) continue
    if (achada !== null) return null
    achada = chave.slice(prefixo.length)
  }
  return achada
}

/**
 * Which voice room of this channel a person is in, wherever the menu opens from.
 *
 * The sidebar voice list knows the room from the click. The member panel and the
 * profile page do not, and without this answer their menu had no "Move to"
 * (1.3.30). Two sources, for the reason of `quemEstaNaSala`: the peers of our own
 * call (they count before their announcement arrives) and the live server
 * announcements.
 *
 * @returns the room, or `null` when the person is in no voice room of this channel.
 */
export function voiceRoomOf(
  channel: string,
  who: string,
  voiceByRoom: ReadonlyMap<string, Map<string, number>>,
  now: number,
  call?: { channel: string | null; room: string | null; peers: readonly { address: string }[] },
): string | null {
  if (call && call.channel === channel && call.room && call.peers.some((peer) => peer.address === who)) {
    return call.room
  }
  const prefix = chaveDaSala(channel, "")
  for (const [key, inside] of voiceByRoom) {
    if (!key.startsWith(prefix)) continue
    if (presencasVivas(inside, now).has(who)) return key.slice(prefix.length)
  }
  return null
}

/**
 * Whether a voice room key is the AFK room of its channel.
 *
 * The AFK room is not a call (25/11/2026): people there are idle. They stay listed
 * under the room in the sidebar, and nothing else marks them "in a call".
 */
export function ehChaveDaSalaAfk(chave: string, salaAfkDe: (channel: string) => string | null): boolean {
  const corte = chave.indexOf("\u0000")
  if (corte < 0) return false
  const afk = salaAfkDe(chave.slice(0, corte))
  return afk !== null && chave.slice(corte + 1) === afk
}

/**
 * Who is in a call per channel, without whoever only sits in the AFK room.
 *
 * The founder saw "7, 13 are in a call / Join" at the top of a channel where those
 * two were only in the AFK room. `ringing` counts everyone in voice; this is the
 * view for the banner, its count and the channel's call marks.
 *
 * Someone with a live presence in another room of the channel still counts when
 * that presence is the newer one: the AFK room never hides a real call.
 *
 * @returns the same map when nothing changes, so memoised readers keep it.
 */
export function semSalaAfk(
  ringing: Map<string, Map<string, number>>,
  vozPorSala: ReadonlyMap<string, Map<string, number>>,
  salaAfkDe: (channel: string) => string | null,
  agora: number,
): Map<string, Map<string, number>> {
  let next: Map<string, Map<string, number>> | null = null
  for (const [canal, quem] of ringing) {
    const afk = salaAfkDe(canal)
    if (afk === null) continue
    const chaveAfk = chaveDaSala(canal, afk)
    const naAfk = presencasVivas(vozPorSala.get(chaveAfk) ?? new Map(), agora)
    if (naAfk.size === 0) continue
    const prefixo = chaveDaSala(canal, "")
    const noutraSala = new Set<string>()
    for (const [chave, dentro] of vozPorSala) {
      if (chave === chaveAfk || !chave.startsWith(prefixo)) continue
      // Only a presence newer than the AFK one. An older one is a room the person
      // left without a goodbye: while it stayed live, the banner came back.
      for (const [pessoa, quando] of presencasVivas(dentro, agora)) {
        if (quando >= (naAfk.get(pessoa) ?? -Infinity)) noutraSala.add(pessoa)
      }
    }
    const ficam = new Map([...quem].filter(([pessoa]) => !naAfk.has(pessoa) || noutraSala.has(pessoa)))
    if (ficam.size === quem.size) continue
    next ??= new Map(ringing)
    if (ficam.size === 0) next.delete(canal)
    else next.set(canal, ficam)
  }
  return next ?? ringing
}
