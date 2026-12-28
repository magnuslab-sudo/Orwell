import type { Profile } from "../../bridge.js"
import type { Apuramento } from "../../lib/votacoes.js"
import type { ChatMessage, MediaItem } from "../../types.js"
import type { PostEngagement, Vote } from "./engagement.js"

/**
 * Where a feed view gets its posts from: the SOURCE.
 *
 * Every feed view (Focus, Grid, List, phone) draws a source, never "the friends
 * feed" by name. Today there is one host, `Social.tsx`, whose source is the
 * friends feed of this account. A community feed room (plan section 12) is the
 * second host, with the room as its source. Both pass the same shape, so the
 * views do not know which one they draw.
 *
 * Everything here is already folded by the host: the posts in reading order
 * (newest first), the engagement per post id, the poll tallies. A view never
 * folds messages itself; that keeps one fold per screen, not one per view.
 */
export interface FonteDoFeed {
  /** What kind of feed this is. Views use it only for wording. */
  tipo: "amigos" | "sala"
  semInteracoes?: boolean
  /** The posts to draw, newest first, already filtered (tag, hidden). */
  posts: ChatMessage[]
  engagement: ReadonlyMap<string, PostEngagement>
  apuramentos: ReadonlyMap<string, Apuramento>
  me: string | null
  nameFor: (sender: string) => string
  directory: Map<string, Profile>
  presenceFor?: ((address: string) => "active" | "away" | "busy" | "idle") | undefined
  presenceHint?: string | undefined
  /**
   * Can comments be added to this post? Absent means yes. A community room
   * answers "no" for a post whose comments staff locked (slice J).
   */
  comentariosAbertos?: ((post: ChatMessage) => boolean) | undefined
  /**
   * May this person delete this post (1.4.14)? Absent means only their own. A
   * community room answers yes for its moderators too, so the post menu shows.
   */
  mayDelete?: ((post: ChatMessage) => boolean) | undefined
}

/** What the person can do from any view. The host owns the effects. */
export interface AccoesDoFeed {
  vote: (post: ChatMessage, choice: Vote) => void
  /** React to the post, or to one of its comments. See `usePostActions`. */
  reagir: (post: ChatMessage, emoji: string, comentario?: string) => void
  /** A comment, or a reply to the comment `parent`. */
  /** `false`: it did not go out. See `usePostActions`. */
  comment: (post: ChatMessage, body: string, parent?: string) => Promise<boolean>
  deleteComment: (post: ChatMessage, id: string) => void
  votar: (post: ChatMessage, opcao: number) => void
  /** Click on the author's name. */
  onOpenProfile?: ((address: string, channel: string) => void) | undefined
  /** Right-click or long press on the author's name. */
  onUserMenu?: ((address: string, at: { x: number; y: number }, channel: string) => void) | undefined
  /** The "…" menu of a post. */
  onPostMenu: (post: ChatMessage, at: { x: number; y: number }) => void
  onOpenImage: (item: MediaItem) => void
  activeTag: string | null
  onTagClick: (tag: string) => void
}

/** The key of a post across sources: a post id is unique only inside its channel. */
export function chaveDaPublicacao(post: ChatMessage): string {
  return `${post.channel}:${post.payload.id ?? ""}`
}
