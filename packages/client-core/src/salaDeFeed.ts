/**
 * Community feed rooms (feed plan, section 12; slice J).
 *
 * A feed room is a TEXT room with `layout: "feed"` in its `channel.meta`, not a
 * third `kind`: an unknown `kind` rejects the whole `channel.meta` in every
 * client already installed (and with it the `removed` tombstone), while an
 * unknown `layout` reads as an ordinary text room. Older clients see the room
 * and its chat; they do not draw the posts, and nothing of theirs breaks.
 *
 * Posts in the room are ordinary `post` payloads with `room`, sent in the
 * community channel. Staff acts are ordinary `post.reaction` payloads with an
 * empty `emoji` and the reserved `pin` or `mod` field (slice B): an older
 * thumbs fold skips them like a poll vote.
 *
 * **Authority is judged by every receiver, failing closed.** Who acted is the
 * sender MLS authenticated, never a field. The host passes `pode`, which asks
 * the room permissions (`permissoesEm`: `fixar` to pin, `moderar` to hide or
 * lock comments). An act from someone without the power, or a judge that
 * cannot answer, changes nothing.
 */

export interface EntradaDaSala {
  seq: number
  sender: string
  channel: string
  payload: { t: string } & Readonly<Record<string, unknown>>
}

export type PoderDaEquipa = "fixar" | "moderar"

export interface EstadoDaSalaDeFeed {
  fixadas: ReadonlySet<string>
  escondidas: ReadonlySet<string>
  comentariosFechados: ReadonlySet<string>
}

const ACCOES_DE_ESCONDER: Readonly<Record<string, boolean>> = { hide: true, unhide: false }
const ACCOES_DE_FECHAR: Readonly<Record<string, boolean>> = { "lock-comments": true, "unlock-comments": false }

function texto(valor: unknown): string | undefined {
  return typeof valor === "string" && valor !== "" ? valor : undefined
}

/** Ask the judge; anything but a plain `true` is a no. */
function autorizado(pode: (quem: string, poder: PoderDaEquipa) => boolean, quem: string, poder: PoderDaEquipa): boolean {
  try {
    return pode(quem, poder) === true
  } catch {
    return false
  }
}

/**
 * Fold the staff acts of a channel: pins, hidden posts, locked comments.
 * Per target, the latest authorised act wins (`at`, then server order).
 */
export function dobrarSalaDeFeed(
  entradas: readonly EntradaDaSala[],
  pode: (quem: string, poder: PoderDaEquipa) => boolean,
): EstadoDaSalaDeFeed {
  const ordenadas = [...entradas].sort((a, b) => a.seq - b.seq)
  const ultimo = new Map<string, { valor: boolean; at: number }>()
  const registar = (chave: string, valor: boolean, at: number): void => {
    const antes = ultimo.get(chave)
    if (!antes || at >= antes.at) ultimo.set(chave, { valor, at })
  }
  for (const entrada of ordenadas) {
    if (entrada.payload.t !== "post.reaction") continue
    const alvo = texto(entrada.payload["target"])
    if (!alvo) continue
    const at = typeof entrada.payload["at"] === "number" ? entrada.payload["at"] : 0
    const pin = entrada.payload["pin"] as { pinned?: unknown } | undefined
    if (pin && typeof pin.pinned === "boolean" && autorizado(pode, entrada.sender, "fixar")) registar(`fixada ${alvo}`, pin.pinned, at)
    const mod = entrada.payload["mod"] as { action?: unknown } | undefined
    const accao = typeof mod?.action === "string" ? mod.action : undefined
    if (accao && autorizado(pode, entrada.sender, "moderar")) {
      if (accao in ACCOES_DE_ESCONDER) registar(`escondida ${alvo}`, ACCOES_DE_ESCONDER[accao] as boolean, at)
      if (accao in ACCOES_DE_FECHAR) registar(`fechada ${alvo}`, ACCOES_DE_FECHAR[accao] as boolean, at)
    }
  }
  const comPrefixo = (prefixo: string): Set<string> =>
    new Set([...ultimo].filter(([chave, { valor }]) => valor && chave.startsWith(prefixo)).map(([chave]) => chave.slice(prefixo.length)))
  return { fixadas: comPrefixo("fixada "), escondidas: comPrefixo("escondida "), comentariosFechados: comPrefixo("fechada ") }
}

/**
 * The posts of one feed room, newest first, pinned ones on top. Hidden posts
 * leave the list for members; staff (`veEscondidas`) still sees them, last, so
 * they can be shown again.
 */
export function publicacoesDaSala(
  entradas: readonly EntradaDaSala[],
  sala: string,
  estado: EstadoDaSalaDeFeed,
  { veEscondidas }: { veEscondidas: boolean },
): EntradaDaSala[] {
  const daSala = entradas.filter((entrada) => entrada.payload.t === "post" && (texto(entrada.payload["room"]) ?? "") === sala)
  const id = (entrada: EntradaDaSala): string => texto(entrada.payload["id"]) ?? ""
  const quando = (entrada: EntradaDaSala): number => (typeof entrada.payload["postedAt"] === "number" ? entrada.payload["postedAt"] : 0)
  const visiveis = daSala.filter((entrada) => veEscondidas || !estado.escondidas.has(id(entrada)))
  const peso = (entrada: EntradaDaSala): number => (estado.escondidas.has(id(entrada)) ? 2 : estado.fixadas.has(id(entrada)) ? 0 : 1)
  return visiveis.sort((a, b) => peso(a) - peso(b) || quando(b) - quando(a) || b.seq - a.seq)
}

/** A staff act: pin or unpin, or a moderation action. */
export type AccaoDaEquipa = { pin: { pinned: boolean } } | { mod: { action: "hide" | "unhide" | "lock-comments" | "unlock-comments" } }

/** A staff act as the payload it travels in (the reserved fields of `post.reaction`). */
export function accaoDaEquipa(
  alvo: string,
  accao: AccaoDaEquipa,
  at: number = Date.now(),
): { t: "post.reaction"; id: string; target: string; emoji: ""; at: number; remove: false } & AccaoDaEquipa {
  return { t: "post.reaction", id: crypto.randomUUID(), target: alvo, emoji: "", at, remove: false, ...accao }
}
