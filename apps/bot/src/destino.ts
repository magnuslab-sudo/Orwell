import { ErroDoBot } from "./erros.js"
import type { CanalListado } from "./servidorLocal.js"

/**
 * Where a post goes: the channel and the room, given by name or by address.
 *
 * A name is easier to write in a script, and an address never changes. Both
 * work. A channel name that two of the bot's channels share is refused: the
 * caller must use the address, or the post could land in the wrong place.
 * Names compare without case. No room is the channel's default room.
 */
export function resolverDestino(canais: readonly CanalListado[], channel: string, room?: string): { canal: string; sala?: string } {
  const porEndereco = canais.find((c) => c.channel === channel)
  const porNome = porEndereco ? [porEndereco] : canais.filter((c) => c.name.toLowerCase() === channel.toLowerCase())
  if (porNome.length === 0) throw new ErroDoBot(404, "unknown-channel", "The bot is not in that channel. Use GET /channels to see its channels.")
  if (porNome.length > 1) throw new ErroDoBot(409, "ambiguous-channel", "Two or more channels of the bot have that name. Use the channel address.")
  const canal = porNome[0]!
  if (room === undefined) return { canal: canal.channel }
  const sala = canal.rooms.find((s) => s.room === room) ?? onlyOne(canal.rooms.filter((s) => s.name.toLowerCase() === room.toLowerCase()))
  if (!sala) throw new ErroDoBot(404, "unknown-room", "That channel has no such room. Use GET /channels to see its rooms.")
  if (sala.kind !== "text") throw new ErroDoBot(400, "voice-room", "That is a voice room. Post to a text room.")
  return { canal: canal.channel, sala: sala.room }
}

function onlyOne<T>(lista: T[]): T | undefined {
  if (lista.length > 1) throw new ErroDoBot(409, "ambiguous-room", "Two or more rooms of that channel have that name. Use the room id.")
  return lista[0]
}
