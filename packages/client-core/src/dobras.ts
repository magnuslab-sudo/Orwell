/**
 * The folds of a channel's content, in one place (phase S1 of absolute sync).
 *
 * A fold reads a list of events and returns the state they create: the conversation with
 * edits, the wall, likes and comments, votes. Before they lived in the UI (`feedOf`,
 * `comEmendas`, `engagementOf`, `votosDe`) and each had its own ordering rule. Now the UI
 * and the core read the same ones. Two accounts with the same events must see the same state,
 * and the sync summary (S4) must measure what the screen shows.
 *
 * The rules, §7 of the plan:
 *
 * 1. Order is the SERVER's: the `seq` within the channel. One of our sends that does not
 *    yet have the echo `seq` (`-1`) comes after the largest `seq` seen when it left (`apos`,
 *    recorded in the send) or, without that mark, after the largest `seq` seen up to its
 *    position in the list.
 * 2. The sender is the authenticated MLS participant, never a payload field.
 * 3. An edit counts only if from the author. The latest by server order wins.
 * 4. A tombstone from the author is absorbing: after it, nothing about the target returns.
 *    A tombstone from someone with `moderar` (phase 3) is also absorbing, but does not remove
 *    the message: it hides the content and leaves the line, so you read "Message deleted by
 *    moderation" where it was.
 * 5. Timestamped state (votes, likes) wins by the author's timestamp, and server order breaks
 *    ties only among equal timestamps. A resend keeps the original timestamp, so it does not
 *    beat a newer change.
 *
 * Property test in `dobras.test.ts`: shuffling the input (keeping `seq`) always gives the
 * same output.
 */

import { competingStamp } from "./sessao/actStamps.js"
import { entryMediaBytes } from "./medidaDeMedia.js"
import type { RefDeMedia } from "./vault.js"

/**
 * How a copy's media are weighed (`entryMediaBytes`): the vault references
 * (`contents.media`) and what is in the store (`armazem.tem`). Without
 * `media`, a reference weighs 1 and loses to an `inline` from an old sibling.
 */
export interface PesoDosMedia {
  presente?: (sha: string) => boolean
  media?: Readonly<Record<string, RefDeMedia>>
}

/** The minimum a fold reads from an entry. It serves the vault and the interface. */
export interface EntradaDeDobra {
  seq: number
  sender: string
  /** The largest `seq` of the channel when this send of ours left. Only in sends without echo. */
  apos?: number | undefined
  channel?: string
  payload: { t: string }
}

/** Read a payload field without assuming its shape (the vault stores payloads raw). */
function campo(entrada: EntradaDeDobra, nome: string): unknown {
  return (entrada.payload as Record<string, unknown>)[nome]
}

function texto(valor: unknown): string | undefined {
  return typeof valor === "string" ? valor : undefined
}

function numero(valor: unknown): number | undefined {
  return typeof valor === "number" && Number.isFinite(valor) ? valor : undefined
}

// ------------------------------------------------------------------- ordem

/**
 * The sort key of each entry: the `seq`, or, in a send without echo, the largest
 * `seq` seen when it left.
 */
export function chavesDeOrdem(entradas: readonly EntradaDeDobra[]): number[] {
  let maior = -1
  return entradas.map((entrada) => {
    if (entrada.seq > maior) maior = entrada.seq
    if (entrada.seq >= 0) return entrada.seq
    return entrada.apos !== undefined && entrada.apos >= 0 ? entrada.apos : maior
  })
}

/**
 * The entries in server order, with our sends in the place they were said.
 *
 * Tiebreaker, in order: the key; an event with a real `seq` before a send of ours with
 * the same key (the send left AFTER seeing that `seq`); position in the list. Position is
 * the last word because it is the only thing two sends without a `seq` from the same device
 * have in common.
 *
 * **What this fixes.** The two folds that decide access, friendships and invites
 *, consume in array order, and the array is not ordered: `appendHistory` pushes
 * to the end, and it is the path for EVERYTHING the server delivers, live or
 * recovered. A `friend.remove` with `seq` 5 recovered from a gap after an `accept`
 * with `seq` 50 already stored ends up after it in the array and before it in
 * time: the fold reads accept→remove and declares a live friendship undone. With
 * invites the form is the same and the consequence is different: an `inviteReply`
 * read before the `invite` it answers falls through the `if (!tie) continue` in
 * `foldInviteTies` and is never considered again, so the accepter receives no seat.
 *
 * **Why this does NOT reopen the door that `foldFriendTies` closes on `sentAt`.**
 * `sentAt` is written by the sender, and ordering by it would let someone date a
 * `friend.accept` before a rejection. `seq` is from the SERVER: the number by which
 * it orders the channel, the number by which MLS commits apply (`#recuperarUmaVez`
 * reads strictly by `seq`), and the same number recovery uses as anchor. Whoever
 * picks it already picks the order we deliver everything in; what they can no
 * longer do is lie about their position.
 *
 * **Our sends have no `seq`** (`-1`: they never go around the server) **and do not
 * go to the end.** Putting them at the end would open a new door and measure it:
 * our request followed by their rejection would read rejection→request, and a
 * rejected request would reappear pending. They take by key the HIGHEST `seq` seen
 * up to where they are, which is what we know about when they happened; JS `sort`
 * is stable, so they tie with that event and end up after it, in insertion order.
 */
export function porOrdemDoServidor<E extends EntradaDeDobra>(entradas: readonly E[]): E[] {
  const chaves = chavesDeOrdem(entradas)
  return entradas
    .map((entrada, indice) => ({ entrada, indice, chave: chaves[indice] ?? -1 }))
    .sort(
      (a, b) =>
        a.chave - b.chave ||
        (a.entrada.seq >= 0 ? 0 : 1) - (b.entrada.seq >= 0 ? 0 : 1) ||
        a.indice - b.indice,
    )
    .map((item) => item.entrada)
}

/**
 * Whether the proposal beats what is stored, in a timestamped record.
 *
 * A larger timestamp wins. On a tie, a larger server `seq` wins; an unknown `seq`
 * (`-1` or absent) loses to a known one; two unknowns give the win to the proposal, which is
 * what we always did (the most recent to arrive). Pure, so all the vault records (rooms,
 * categories, roles, assignments, banner) decide the same way.
 *
 * A stamp past the bound competes with its effective value (`ef`, 1.4.20, see
 * `sessao/actStamps.ts`). `agora`, when given, is the best server time this
 * device knows: a stored stamp far past it no longer holds its key.
 */
export function venceCarimbo(
  guardado: { at: number; seq?: number | undefined; ef?: number | undefined } | undefined,
  proposta: { at: number; seq?: number | undefined; ef?: number | undefined },
  agora?: number,
): boolean {
  if (!guardado) return true
  const nosso = competingStamp(guardado, agora)
  const dele = competingStamp(proposta)
  if (dele !== nosso) return dele > nosso
  const a = guardado.seq ?? -1
  const b = proposta.seq ?? -1
  if (a < 0 || b < 0) return b >= 0 || a < 0
  return b >= a
}

// ------------------------------------------------------------- emendas

/**
 * Who can delete other people's messages (the `moderar` power, phase 3).
 *
 * A question, not a list, like `podeAtender` for tickets: whoever answers it is `powersOf`,
 * which lives in the session and knows the channel foundation and roles. Absent means nobody,
 * which is what these folds always did.
 */
export interface OpcoesDaConversa {
  modera?: ((sender: string) => boolean) | undefined
}

/**
 * One judged edit. `rich` is the edit's formatted text as stored (the vault keeps
 * payloads raw; the reader validates it before drawing), or `undefined` when the
 * edit carried none: a post's formatting then goes away (`dobrarMural`).
 */
interface Edicao {
  body: string
  editedAt: number
  rich: unknown
}

/** The edits (`edit`, `redact`) of each target, already judged: author only, by server order. */
function emendasDe(
  ordenadas: readonly EntradaDeDobra[],
  autorDe: (alvo: string) => string | undefined,
  modera?: (sender: string) => boolean,
): {
  apagadas: Set<string>
  moderadas: Set<string>
  edicoes: Map<string, Edicao>
} {
  const apagadas = new Set<string>()
  const moderadas = new Set<string>()
  const edicoes = new Map<string, Edicao>()
  for (const entrada of ordenadas) {
    const t = entrada.payload.t
    if (t !== "edit" && t !== "redact") continue
    const alvo = texto(campo(entrada, "target"))
    if (!alvo) continue
    // A closing edit changes no text: the poll fold reads it (`fechosDe`, in the interface).
    if (t === "edit" && campo(entrada, "closePoll") === true) continue
    const autor = autorDe(alvo)
    /*
      The tombstone of who moderates, on the message of ANOTHER person.

      Judged against the MLS-authenticated sender, like everything here, and against
      the roles this device knows NOW: whoever loses the power loses the tombstones they
      left, and messages return. This is the same reading the ticket board applies to
      `atender`, and the cost is the same: two devices with different roles see different
      things, and neither is wrong.

      Without an original there is nothing to hide, and the tombstone waits for it, like
      the author's: the message can arrive later, through recovered history.
    */
    if (t === "redact" && autor !== undefined && autor !== entrada.sender && modera?.(entrada.sender)) {
      moderadas.add(alvo)
      continue
    }
    // Without an original, there is nothing to edit; and you do not edit someone else's work.
    if (autor !== entrada.sender) continue
    if (t === "redact") {
      apagadas.add(alvo)
      continue
    }
    // Server order wins for the last one; two sends from us without `seq` follow
    // the order they left in (see `porOrdemDoServidor`).
    edicoes.set(alvo, {
      body: texto(campo(entrada, "body")) ?? "",
      editedAt: numero(campo(entrada, "editedAt")) ?? 0,
      rich: campo(entrada, "rich"),
    })
  }
  return { apagadas, moderadas, edicoes }
}

/**
 * What remains of a message deleted by moderation: the row, without content.
 *
 * Text, attachments, cards, mentions and votes go away. Everything else stays
 * (room, `id`, date, ticket mark), so the row stays in place and the ticket
 * board keeps counting what it counted. `moderada` is the mark the interface
 * reads to write "Message deleted by moderation".
 *
 * Text stays in each member's vault, encrypted as always: this is what every
 * honest app shows, not an erasure. A modified app shows everything.
 */
function semConteudo<E extends EntradaDeDobra>(dita: E): E {
  const { poll: _votacao, editedAt: _editada, ...resto } = dita.payload as Record<string, unknown>
  return {
    ...dita,
    payload: { ...resto, body: "", attachments: [], links: [], mentions: [], moderada: true } as unknown as E["payload"],
  }
}

/**
 * The conversation with the author's own edits applied.
 *
 * Returns only the `message`, in the order they arrived (the interface sorts the
 * timeline itself). An edited message stays in the same place. A message deleted
 * by the author goes away. One deleted by moderation stays, without content
 * (`semConteudo`).
 */
export function dobrarConversa<E extends EntradaDeDobra>(entradas: readonly E[], opcoes: OpcoesDaConversa = {}): E[] {
  const ditas = entradas.filter((entrada) => entrada.payload.t === "message")
  const autor = new Map<string, string>()
  for (const dita of ditas) {
    const id = texto(campo(dita, "id"))
    if (id && !autor.has(id)) autor.set(id, dita.sender)
  }
  const { apagadas, moderadas, edicoes } = emendasDe(
    porOrdemDoServidor(entradas),
    (alvo) => autor.get(alvo),
    opcoes.modera,
  )
  return ditas
    .filter((dita) => !apagadas.has(texto(campo(dita, "id")) ?? ""))
    .map((dita) => {
      // Moderation beats editing: what was hidden does not come back if the author
      // rewrites it. It is the same rule as the author's tombstone, which is absorptive.
      if (moderadas.has(texto(campo(dita, "id")) ?? "")) return semConteudo(dita)
      const edicao = edicoes.get(texto(campo(dita, "id")) ?? "")
      if (!edicao) return dita
      return { ...dita, payload: { ...dita.payload, body: edicao.body, editedAt: edicao.editedAt } }
    })
}

// ------------------------------------------------------------------ mural

/** Tags in a text: `#palavra`, no duplicates, up to thirty. */
export function etiquetasDe(text: string): string[] {
  return [...new Set([...text.matchAll(/#([\p{L}\p{N}_]{1,32})/gu)].map((match) => match[1] as string))].slice(0, 30)
}

function temAnexos(entrada: EntradaDeDobra): boolean {
  const media = campo(entrada, "media")
  const links = campo(entrada, "links")
  return (Array.isArray(media) && media.length > 0) || (Array.isArray(links) && links.length > 0)
}

/**
 * A post by `id` and author, no matter how many times it was said.
 *
 * The first one stays. The exception is media: a copy stored without the bytes
 * (an `evicted` marker from an old sibling, or from a version 2 vault) and a
 * republication that brings them. The most complete copy stays
 * (`entryMediaBytes`, which counts references and thumbnails); on a tie, the
 * one with attachments over the one with none, and then the first.
 */
function colapsarCopias<E extends EntradaDeDobra>(posts: readonly E[], peso: PesoDosMedia): E[] {
  const porChave = new Map<string, E>()
  /** The first copy of each post that carries `rich`. */
  const comRich = new Map<string, E>()
  for (const post of posts) {
    const chave = `${post.sender} ${texto(campo(post, "id")) ?? ""}`
    if (campo(post, "rich") !== undefined && !comRich.has(chave)) comRich.set(chave, post)
    const guardada = porChave.get(chave)
    if (!guardada) {
      porChave.set(chave, post)
      continue
    }
    const aqui = entryMediaBytes(guardada, peso.presente, peso.media)
    const la = entryMediaBytes(post, peso.presente, peso.media)
    if (la > aqui || (la === aqui && !temAnexos(guardada) && temAnexos(post))) porChave.set(chave, post)
  }
  /*
    The richer copy (feed plan, §2.4). An old sibling device of the author
    republishes the post without `rich` (its schema dropped the field before its
    vault stored it). Media decide which copy stays, as above; the formatting then
    comes from the copy that has it, when both say the same caption. Same author
    and same `id`, so it is the same post: nothing here takes text from anyone else.
  */
  return [...porChave].map(([chave, post]) => {
    const rica = comRich.get(chave)
    if (!rica || campo(post, "rich") !== undefined) return post
    if (texto(campo(rica, "caption")) !== texto(campo(post, "caption"))) return post
    return { ...post, payload: { ...post.payload, rich: campo(rica, "rich") } }
  })
}

/**
 * The feed: posts, most recent first, with the author's edits.
 *
 * `donoDoFeed(canal)` tells who owns each channel's feed, or `null` if the
 * channel is not a feed. A post counts only in the author's feed: followers of
 * someone have a place in their feed and can write there, but cannot post in the
 * owner's name.
 *
 * The final order is by the author's `postedAt`, and a post's place does not
 * change with an edit: boosting what you edit was a sign of highlight.
 */
export function dobrarMural<E extends EntradaDeDobra>(
  entradas: readonly E[],
  donoDoFeed: (canal: string) => string | null,
  peso: PesoDosMedia = {},
): E[] {
  const posts = colapsarCopias(
    entradas.filter(
      (entrada) =>
        entrada.payload.t === "post" &&
        entrada.channel !== undefined &&
        donoDoFeed(entrada.channel) === entrada.sender,
    ),
    peso,
  )
  const autor = new Map<string, string>()
  for (const post of posts) {
    const id = texto(campo(post, "id"))
    if (id && !autor.has(id)) autor.set(id, post.sender)
  }
  const { apagadas, edicoes } = emendasDe(porOrdemDoServidor(entradas), (alvo) => autor.get(alvo))
  return posts
    .filter((post) => !apagadas.has(texto(campo(post, "id")) ?? ""))
    .map((post) => {
      const edicao = edicoes.get(texto(campo(post, "id")) ?? "")
      if (!edicao) return post
      // An edit without `rich` clears the formatting (§2.4): it came from a client that
      // did not know it, and its caption is the text the author wants now.
      const { rich: _antes, ...semRich } = post.payload as Record<string, unknown>
      return {
        ...post,
        payload: {
          ...semRich,
          caption: edicao.body,
          tags: etiquetasDe(edicao.body),
          editedAt: edicao.editedAt,
          ...(edicao.rich !== undefined ? { rich: edicao.rich } : {}),
        } as unknown as E["payload"],
      }
    })
    .sort((a, b) => (numero(campo(b, "postedAt")) ?? 0) - (numero(campo(a, "postedAt")) ?? 0))
}

// ----------------------------------------------------- likes and comments

/** The two thumbs that every version knows. Thumbs up is also Like. */
export const GOSTO = "👍"
export const NAO_GOSTO = "👎"

export type Vote = "up" | "down"

/**
 * The reactions on posts and on comments (1.3.40): the
 * Facebook set, in this order. Like, Love, Care, Haha, Wow, Sad, Angry.
 *
 * Read from 1.3.39, written from 1.4.0. Each is an ordinary `post.reaction` with
 * this `emoji`; on a comment, `target` is the comment's `id`. A client up to
 * 1.3.38 counts only thumbs, so it ignores the other six (its fold skips an emoji
 * that is not a thumb) and keeps whatever thumb the person had.
 */
export const REACCOES_DO_MURAL = ["👍", "❤️", "🤗", "😆", "😮", "😢", "😡"] as const
export type ReaccaoDoMural = (typeof REACCOES_DO_MURAL)[number]

/**
 * The reactions this version READS: the set, plus thumbs down, which old data
 * carries (decision 4 takes the button away, not the votes already given).
 */
const LEGIVEIS: readonly string[] = [...REACCOES_DO_MURAL, NAO_GOSTO]

/**
 * A reaction this version reads, normalised, or `null`.
 *
 * The heart comes with and without the emoji variation selector, depending on
 * the keyboard; both are Love. Anything else (an emoji outside the set, an empty
 * one, text) is not a reaction here, as a non-thumb was not a vote before.
 */
export function reaccaoLegivel(emoji: unknown): string | null {
  if (emoji === "❤") return "❤️"
  return typeof emoji === "string" && LEGIVEIS.includes(emoji) ? emoji : null
}

export interface PostComment {
  id: string
  sender: string
  body: string
  postedAt: number
  /**
   * The thread this comment hangs under: the `id` of a TOP-LEVEL comment of the
   * same post, or absent for a top-level comment. Depth is flattened to two
   * levels: a reply to a reply hangs under the same top-level comment.
   */
  parent?: string
  /**
   * Who the reply answers, when it answers a reply (so the screen can say "Reply
   * to <name>"). Absent on top-level comments and on direct replies.
   */
  respondeA?: string
  /** Reactions on this comment, one per person. */
  reaccoes: FichaDeReaccao[]
}

export interface PostEngagement {
  up: number
  down: number
  /** This account's vote, so the thumb shows loaded. */
  mine: Vote | null
  /** This account's reaction, any of the readable ones, or `null`. */
  minha: string | null
  /** The reactions on the post: one per person, the chip with most people first. */
  reaccoes: FichaDeReaccao[]
  comments: PostComment[]
}

export const NO_ENGAGEMENT: PostEngagement = { up: 0, down: 0, mine: null, minha: null, reaccoes: [], comments: [] }

function voteOf(emoji: unknown): Vote | null {
  if (emoji === GOSTO) return "up"
  if (emoji === NAO_GOSTO) return "down"
  return null
}

/** How deep a `parent` chain is followed before it counts as broken. */
const PROFUNDIDADE_MAX = 64

/** Each person's current reaction on one target, with the order of their press. */
type ReaccoesDoAlvo = Map<string, { emoji: string | null; at: number; ordem: number }>

/** The chips of one target: most people first, then the order of the set. */
function fichasDe(pessoas: ReaccoesDoAlvo | undefined, me: string | null): FichaDeReaccao[] {
  if (!pessoas) return []
  const porEmoji = new Map<string, { quem: string; ordem: number }[]>()
  for (const [quem, { emoji, ordem }] of pessoas) {
    if (emoji === null) continue
    const lista = porEmoji.get(emoji) ?? []
    lista.push({ quem, ordem })
    porEmoji.set(emoji, lista)
  }
  return [...porEmoji]
    .map(([emoji, lista]) => {
      const quem = lista.sort((a, b) => a.ordem - b.ordem).map((item) => item.quem)
      return { emoji, quem, minha: me !== null && quem.includes(me) }
    })
    .sort((a, b) => b.quem.length - a.quem.length || LEGIVEIS.indexOf(a.emoji) - LEGIVEIS.indexOf(b.emoji))
}

/**
 * The threads of one post's comments (feed plan, §3).
 *
 * A `parent` that is unknown, deleted, the comment itself, or a comment on
 * another post makes the comment top-level. A reply to a reply hangs under the
 * same top-level comment, with `respondeA` saying whom it answers. A loop of
 * parents (only a hostile writer makes one) is broken by making each comment
 * in it top-level.
 */
function comFios(comentarios: readonly (Omit<PostComment, "parent" | "respondeA"> & { pai?: string })[]): PostComment[] {
  const porId = new Map<string, (typeof comentarios)[number]>()
  for (const comentario of comentarios) if (!porId.has(comentario.id)) porId.set(comentario.id, comentario)
  return comentarios.map(({ pai, ...comentario }) => {
    const imediato = pai !== undefined ? porId.get(pai) : undefined
    if (!imediato || imediato.id === comentario.id) return comentario
    let raiz = imediato
    const vistos = new Set([comentario.id, imediato.id])
    for (let passo = 0; passo < PROFUNDIDADE_MAX; passo++) {
      const acima = raiz.pai !== undefined ? porId.get(raiz.pai) : undefined
      if (!acima) break
      if (vistos.has(acima.id)) return comentario
      vistos.add(acima.id)
      raiz = acima
    }
    return {
      ...comentario,
      parent: raiz.id,
      ...(imediato.id !== raiz.id ? { respondeA: imediato.sender } : {}),
    }
  })
}

/**
 * Reactions, thumbs and comments on each post, by its `id`.
 *
 * **One reaction per person per target** (post or comment), as in Facebook
 * (decision 4): the higher timestamp of that person wins, server order breaks
 * ties, and a removal takes the person's reaction away. With thumbs only, which
 * is all the data that exists before 1.4.0, this is exactly the old rule, and
 * `up`, `down` and `mine` come out the same. A reaction from the set replaces the
 * person's thumb here; a 1.3.38 keeps showing the thumb, because it skips the
 * reaction (the writer, in 1.4.0, can send the thumb's removal first).
 *
 * A comment counts once per author and `id`, and only goes away if the author
 * deletes it; the tombstone holds even if it arrives before the comment.
 *
 * Not reactions: a poll vote (numeric `vote`, counted in `dobrarVotos`), the
 * reserved staff acts of feed rooms (`pin`, `mod`), and any emoji outside the
 * readable set.
 */
export function dobrarEnvolvimento(entradas: readonly EntradaDeDobra[], me: string | null): Map<string, PostEngagement> {
  const ordenadas = porOrdemDoServidor(entradas)
  /** target → person → current reaction. */
  const reaccoes = new Map<string, ReaccoesDoAlvo>()
  const comments = new Map<string, (Omit<PostComment, "parent" | "respondeA" | "reaccoes"> & { pai?: string })[]>()
  /** comment id → who asked to delete it. */
  const redactedBy = new Map<string, Set<string>>()
  const vistos = new Set<string>()
  let ordem = 0

  for (const entrada of ordenadas) {
    const { sender } = entrada
    const t = entrada.payload.t
    const target = texto(campo(entrada, "target"))
    if (!target) continue

    if (t === "redact") {
      const askers = redactedBy.get(target) ?? new Set<string>()
      askers.add(sender)
      redactedBy.set(target, askers)
      continue
    }

    if (t === "post.reaction") {
      if (typeof campo(entrada, "vote") === "number") continue
      if (campo(entrada, "pin") !== undefined || campo(entrada, "mod") !== undefined) continue
      const remove = campo(entrada, "remove") === true
      const emoji = remove ? null : reaccaoLegivel(campo(entrada, "emoji"))
      if (emoji === null && !remove) continue
      const pessoas: ReaccoesDoAlvo = reaccoes.get(target) ?? new Map()
      const known = pessoas.get(sender)
      const at = numero(campo(entrada, "at")) ?? 0
      // Server order: at the same timestamp, the one that arrives later wins.
      if (!known || at >= known.at) {
        pessoas.set(sender, { emoji, at, ordem: known && known.emoji === emoji ? known.ordem : ordem++ })
      }
      reaccoes.set(target, pessoas)
      continue
    }

    if (t === "post.comment") {
      const id = texto(campo(entrada, "id"))
      const body = texto(campo(entrada, "body"))
      if (!id || body === undefined) continue
      // The same comment twice (vault and network, or resend) is one.
      // By author too: the same `id` from another person is a different comment.
      const chave = `${sender} ${id}`
      if (vistos.has(chave)) continue
      vistos.add(chave)
      const pai = texto(campo(entrada, "parent"))
      const list = comments.get(target) ?? []
      list.push({ id, sender, body, postedAt: numero(campo(entrada, "postedAt")) ?? 0, ...(pai !== undefined ? { pai } : {}) })
      comments.set(target, list)
    }
  }

  const idsDeComentarios = new Set<string>()
  for (const list of comments.values()) for (const comentario of list) idsDeComentarios.add(comentario.id)

  const byPost = new Map<string, PostEngagement>()
  for (const [target, pessoas] of reaccoes) {
    // A reaction on a comment is drawn on the comment, not as a post of its own.
    if (idsDeComentarios.has(target)) continue
    let up = 0
    let down = 0
    let minha: string | null = null
    for (const [address, { emoji }] of pessoas) {
      if (emoji === GOSTO) up += 1
      if (emoji === NAO_GOSTO) down += 1
      if (address === me) minha = emoji
    }
    byPost.set(target, { up, down, mine: voteOf(minha), minha, reaccoes: fichasDe(pessoas, me), comments: [] })
  }
  for (const [target, list] of comments) {
    const kept = list
      .filter((entry) => !redactedBy.get(entry.id)?.has(entry.sender))
      .map((entry) => ({ ...entry, reaccoes: fichasDe(reaccoes.get(entry.id), me) }))
    const current = byPost.get(target) ?? { ...NO_ENGAGEMENT }
    // In write order, like a conversation. The timestamp is from who wrote it.
    byPost.set(target, { ...current, comments: comFios(kept.sort((a, b) => a.postedAt - b.postedAt)) })
  }
  return byPost
}

/**
 * Votes in each poll: target → voter → option.
 *
 * Same rule as thumbs: the voter's higher timestamp wins, and server order
 * breaks ties. Removing the vote (`remove`) leaves the person with no choice.
 */
export function dobrarVotos(entradas: readonly EntradaDeDobra[]): Map<string, Map<string, number>> {
  const porAlvo = new Map<string, Map<string, { opcao: number | null; at: number }>>()
  for (const entrada of porOrdemDoServidor(entradas)) {
    if (entrada.payload.t !== "post.reaction") continue
    const alvo = texto(campo(entrada, "target"))
    const vote = numero(campo(entrada, "vote"))
    if (!alvo || vote === undefined) continue
    const porPessoa = porAlvo.get(alvo) ?? new Map<string, { opcao: number | null; at: number }>()
    const conhecido = porPessoa.get(entrada.sender)
    const at = numero(campo(entrada, "at")) ?? 0
    if (!conhecido || at >= conhecido.at) {
      porPessoa.set(entrada.sender, { opcao: campo(entrada, "remove") === true ? null : vote, at })
    }
    porAlvo.set(alvo, porPessoa)
  }
  const votos = new Map<string, Map<string, number>>()
  for (const [alvo, porPessoa] of porAlvo) {
    const escolhas = new Map<string, number>()
    for (const [quem, { opcao }] of porPessoa) if (opcao !== null) escolhas.set(quem, opcao)
    votos.set(alvo, escolhas)
  }
  return votos
}

/** One reaction chip under a message: the emoji, who pressed it, and whether I did. */
export interface FichaDeReaccao {
  emoji: string
  /** Who has this emoji on the message now, by MLS-authenticated sender, in the order they put it on. */
  quem: string[]
  minha: boolean
}

/**
 * Chat reactions (`reaction`) of each message: target → chips.
 *
 * A person may have several different emoji on the same message (1.4.19), and
 * each emoji once. The payload has no `id` and no timestamp, so the rule is
 * server order alone, which every client computes the same way:
 * - a press puts that emoji on the message for that person, next to the ones
 *   they already have. Pressing an emoji they have changes nothing;
 * - a removal takes off that emoji only. The person's other emoji stay.
 *
 * With clients that keep one reaction per person (1.3.20 to 1.4.18):
 * - they switch by sending the new emoji and then the removal of the old one,
 *   and that reads here as what it is: one emoji on, one emoji off;
 * - they draw, of a person with several emoji, only the newest press, and
 *   nothing for that person once the newest one is taken back, until the
 *   person presses again. They never count a person twice. This client sends
 *   nothing more to change that: a press of its own to "put back" what stays
 *   was tried, and a press this device cannot order against its own later
 *   removal is how a reaction comes back by itself.
 *
 * The same act twice (vault and network) changes nothing, because this is a
 * table of who has what, never a counter. Chips keep the order in which each
 * emoji first appeared on the message; people, the order in which each put
 * that emoji on; a chip with nobody left goes away.
 *
 * A reaction on a deleted message is left here on purpose: the line is gone
 * from the conversation fold, so nothing draws it.
 */
export function dobrarReaccoes(entradas: readonly EntradaDeDobra[], me: string | null): Map<string, FichaDeReaccao[]> {
  /** target → emoji, in order of first appearance → who has it now, in the order they put it on. */
  const porAlvo = new Map<string, Map<string, Set<string>>>()
  for (const entrada of porOrdemDoServidor(entradas)) {
    if (entrada.payload.t !== "reaction") continue
    const alvo = texto(campo(entrada, "target"))
    const emoji = texto(campo(entrada, "emoji"))
    if (!alvo || !emoji) continue
    let doAlvo = porAlvo.get(alvo)
    if (!doAlvo) porAlvo.set(alvo, (doAlvo = new Map()))
    if (campo(entrada, "remove") === true) {
      doAlvo.get(emoji)?.delete(entrada.sender)
      continue
    }
    let quem = doAlvo.get(emoji)
    if (!quem) doAlvo.set(emoji, (quem = new Set()))
    // A `Set` keeps the first place: pressing the emoji one already has moves nobody.
    quem.add(entrada.sender)
  }
  const fichas = new Map<string, FichaDeReaccao[]>()
  for (const [alvo, doAlvo] of porAlvo) {
    const lista: FichaDeReaccao[] = []
    for (const [emoji, quem] of doAlvo) {
      if (quem.size > 0) lista.push({ emoji, quem: [...quem], minha: me !== null && quem.has(me) })
    }
    if (lista.length > 0) fichas.set(alvo, lista)
  }
  return fichas
}

// ---------------------------------------------------- identity and key

/**
 * Event key to prevent storing it twice: `tipo|autor|id`.
 *
 * Only for events with `id`. Events without `id` (profile, roles, rooms) have
 * their own vault record and don't go through here. The author is in the key
 * on purpose: the `id` comes from the sender, and without the author a member
 * could hide another person's message by publishing first with their `id`.
 */
export function chaveDoEvento(entrada: { sender: string; payload: { t: string } }): string | null {
  const id = (entrada.payload as Record<string, unknown>)["id"]
  if (typeof id !== "string" || id === "") return null
  return `${entrada.payload.t}|${entrada.sender}|${id}`
}
