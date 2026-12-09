import { deviceKeyAtLeaf, memberAddresses, type GroupSession } from "@enclave/crypto"
import { captionDoRich, lerRich, toBase64, type Attachment, type LinkCard, type Poll, type RichDoc } from "@enclave/protocol"
import { sha256 } from "@noble/hashes/sha2.js"
import type { Folha } from "../sincronia/eleicao.js"
import type { VaultContents } from "../vault.js"

/*
  Pure helpers and plain types of the session (1.3.43, room for the transport
  hooks under the ceiling). Moved from `session.ts` as they were; `session.ts`
  re-exports every public name, so nothing that imports them changes.
*/

/**
 * F10: whether a profile request has an answer (finding 4 from the 0.7.0
 * revision). Pure, so the three guards prove themselves one by one. See
 * `#responderAPedidoDePerfis`.
 *
 * @param ditas the channel accounts when our profile last went out there;
 *   absent when it never went out (or the vault predates this).
 * @param lidoAntesDaLigacao the channel's `lastSeq` when the connection started.
 */
/**
 * The leaves of a ratchet tree with their device keys, as the anti-entropy and the
 * members history read them (A-127). Cached by the tree object: an MLS tree never
 * changes in place (each commit makes a new one), so the same tree gives the same
 * list. In the common room every signal and every presence frame asked for this
 * list, and each time it decoded about 900 credentials again. Frozen: a caller
 * that sorts it in place would change it for everyone.
 */
const folhasPorArvore = new WeakMap<GroupSession["state"]["ratchetTree"], readonly Folha[]>()
export function folhasDaArvore(arvore: GroupSession["state"]["ratchetTree"]): Folha[] {
  const ja = folhasPorArvore.get(arvore)
  if (ja) return ja as Folha[]
  const folhas: Folha[] = []
  for (const [indice, address] of memberAddresses(arvore)) {
    const chave = deviceKeyAtLeaf(arvore, indice)
    if (chave) folhas.push(Object.freeze({ indice, address: String(address), aparelho: toBase64(chave) }))
  }
  Object.freeze(folhas)
  folhasPorArvore.set(arvore, folhas)
  return folhas
}

/**
 * F10: the accounts in a channel whose profile is requested, in order.
 *
 * Those with no profile in the directory, and those with only what a twin device
 * told (`parcial`): that one has the name but not the picture, and counts as
 * missing for anyone connected to publish the full one. Without this, a device
 * fresh from pairing would never ask for anyone's pictures again.
 */
export function contasSemPerfil(
  contas: Iterable<string>,
  eu: string,
  directory: Readonly<Record<string, { parcial?: true }>>,
  /**
   * A-091: the portrait is referenced but its blob is not in the store (an import
   * without images, a killed tab, a failed write). Counts as `parcial`.
   */
  retratoSemBlob: (conta: string) => boolean = () => false,
): string[] {
  return [...contas]
    .filter((conta) => conta !== eu && (directory[conta] === undefined || directory[conta].parcial === true || retratoSemBlob(conta)))
    .sort()
}

/**
 * Whether a channel that grew still needs our whole profile resent (1.3.26). Pure,
 * so each case proves itself without a network. See `#perfilPorReenviar`.
 *
 * Decided by LEAF, not by account: a 1.3.25 device added to an account that was
 * already here needs the resend as much as a new account does.
 *
 * @param publicada the version of our profile last published in this channel, if any.
 * @param aparelhosDitos the device keys of the other leaves when it went out (our own
 *   leaf left out); absent in a vault from before 1.3.26.
 * @param folhas every other leaf of the tree now: its account, its device key, and
 *   whether it declares `EXTENSAO_PERFIS_A_PEDIDO` (it asks for the profiles it lacks).
 *   A new leaf gets the resend when it does not ask. A new device of ours does not
 *   (A-122): it has our profile, the members have it too, and its own device signal
 *   is how they first hear it (`transmitters`).
 */
export function perfilPorReenviar(canal: {
  eu: string
  versao: number
  publicada: number | undefined
  aparelhosDitos: readonly string[] | undefined
  folhas: readonly { conta: string; aparelho: string; pedeOsPerfis: boolean }[]
}): boolean {
  if (canal.publicada !== canal.versao || canal.aparelhosDitos === undefined) return true
  const ditos = new Set(canal.aparelhosDitos)
  // A new leaf of our own account has our profile already (A-122): its device signal is the proof of life.
  return canal.folhas.some((folha) => !ditos.has(folha.aparelho) && folha.conta !== canal.eu && !folha.pedeOsPerfis)
}

/**
 * This member's turn to answer a seat request (30/11/2026, A-038).
 *
 * The server's `ordem` when it sent one: it counts only the connections that heard
 * the request. Without it (an older server), the members of the tree whose address
 * sorts before ours, online or not: in the common room a member past position 20
 * waited over a minute per request and dropped what came meanwhile.
 */
export function vezDeResponder(ordem: number | undefined, members: readonly string[], asker: string, me: string): number {
  if (ordem !== undefined) return ordem
  return members.filter((member) => member !== asker && member < me).length
}

export function resumoDoLivro(bytes: Uint8Array): string {
  return toBase64(sha256(bytes))
}

/** Images and link cards attached to a post. Both travel inside the ciphertext. */
export interface PostExtras {
  media?: Attachment[]
  links?: LinkCard[]
  /** The title the publisher gave the post. See `post.title` in the protocol. */
  title?: string
  /**
   * The poll this post is, if it is one.
   *
   * The caption goes the same way and carries the question and options in full,
   * for anyone who cannot draw the card to read them as text. See `Poll` in the
   * protocol.
   */
  poll?: Poll
  /**
   * The formatted text (`RichDoc`, see `rich.ts` in the protocol). The caption
   * that goes with it must be `captionDoRich(rich)`: see `richParaEnviar`.
   */
  rich?: RichDoc
}

/** What a comment can carry besides its body. */
export interface CommentExtras {
  /** The comment this one answers (a reply). See `post.comment.parent`. */
  parent?: string
}

/**
 * The formatted text that goes out with a post or an edit, checked.
 *
 * One post never says two things: the caption is the plain reading that older
 * clients draw, so it must be exactly `captionDoRich(rich)`. A caller that
 * passes a different caption is refused instead of sending two readings.
 * A poll keeps its caption as the written poll and takes no formatting.
 * A document this version cannot read is refused too: it would be dropped by
 * every reader.
 */
export function richParaEnviar(caption: string, rich: RichDoc | undefined, poll?: Poll): RichDoc | undefined {
  if (rich === undefined) return undefined
  if (poll) throw new Error("a poll cannot carry formatted text")
  const lido = lerRich(rich)
  if (!lido) throw new Error("the formatted text is not valid")
  if (captionDoRich(lido) !== caption) throw new Error("the caption does not match the formatted text")
  return lido
}

/**
 * The `post` payload, for the account's feed or (with `room`) a community feed
 * room. One builder, so both say the same thing: an empty title is no title,
 * a poll and the formatted text only when present, and the formatted text
 * checked against the caption (`richParaEnviar`).
 */
export function payloadDaPublicacao(
  caption: string,
  tags: string[],
  extras: PostExtras,
  room?: string,
): { t: "post"; id: string; postedAt: number; caption: string } & Record<string, unknown> {
  const title = extras.title?.trim()
  const rich = richParaEnviar(caption, extras.rich, extras.poll)
  return {
    t: "post",
    ...(room !== undefined ? { room } : {}),
    id: crypto.randomUUID(),
    postedAt: Date.now(),
    caption,
    media: extras.media ?? [],
    links: extras.links ?? [],
    tags,
    ...(title ? { title } : {}),
    ...(extras.poll ? { poll: extras.poll } : {}),
    ...(rich ? { rich } : {}),
  }
}

export interface InvitePolicy {
  /** Seconds from now. Omit for a code that never expires on its own. */
  expiresInSeconds?: number
  /** Omit for unlimited. */
  maxUses?: number
}

export interface StoredInvite {
  codeHash: string
  expiresAt: number | null
  maxUses: number | null
  uses: number
}

/**
 * Store the list of friends an author shows, if it is theirs most recent.
 *
 * By the author's own `updatedAt`, like the profile (`upsertDirectory`): only
 * they write this list, so their clock is the only one that orders it. Tie goes
 * to whoever arrived later, which is a resend of the same act.
 */
export function guardarListaMostrada(
  contents: VaultContents,
  lista: { author: string; shown: string[]; updatedAt: number },
): void {
  const actual = contents.shownFriends?.[lista.author]
  if (actual && actual.updatedAt > lista.updatedAt) return
  contents.shownFriends = {
    ...contents.shownFriends,
    [lista.author]: { shown: [...new Set(lista.shown)], updatedAt: lista.updatedAt },
  }
}
