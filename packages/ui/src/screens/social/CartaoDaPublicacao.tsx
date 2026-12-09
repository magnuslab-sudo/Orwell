import { AnexosDoItem } from "../../components/AnexoAPedido.js"
import { Avatar } from "../../components/Avatar.js"
import { NomeDePessoa } from "../../components/NomeDePessoa.js"
import { useToqueLongo } from "../../hooks/useToqueLongo.js"
import { donationsOf, formatRelative, formatShortDate, formatStamp } from "../../lib/format.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { NO_ENGAGEMENT } from "./engagement.js"
import type { AccoesDoFeed, FonteDoFeed } from "./fonteDoFeed.js"
import { PostBody } from "./PostBody.js"
import { PostEngagement } from "./PostEngagement.js"

/**
 * The author row of a post: avatar, name, status, time, "edited", and the "…".
 *
 * Shared by every view, so a post says who wrote it and when in the same words
 * everywhere.
 */
export function CabecalhoDaPublicacao({
  post,
  fonte,
  accoes,
}: {
  post: ChatMessage
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
}): React.JSX.Element {
  /* The same menu, with the finger down. See `useToqueLongo`. */
  const aoDedo = useToqueLongo()
  const { me, nameFor, directory, presenceFor, presenceHint } = fonte
  const { onOpenProfile, onUserMenu } = accoes
  const author = directory.get(post.sender)
  return (
    <header>
      <Avatar profile={author} fallback={post.sender[1] ?? "?"} endereco={post.sender} presence={presenceFor?.(post.sender)} presenceTitle={presenceHint} />
      <div className="post-who">
        <button
          type="button"
          className="author"
          title={strings.personProfile.openHint(nameFor(post.sender))}
          onClick={() => onOpenProfile?.(post.sender, post.channel)}
          onContextMenu={(event) => {
            if (!onUserMenu || post.sender === me) return
            event.preventDefault()
            onUserMenu(post.sender, { x: event.clientX, y: event.clientY }, post.channel)
          }}
          {...aoDedo(onUserMenu && post.sender !== me ? (ponto) => onUserMenu(post.sender, ponto, post.channel) : undefined)}
        >
          <NomeDePessoa nome={nameFor(post.sender)} endereco={post.sender} />
        </button>
        <span className="post-meta">
          {author?.statusText && (
            <>
              <span className="post-status">{author.statusText}</span>
              <span className="sep">·</span>
            </>
          )}
          <time title={formatStamp(post.payload.postedAt)}>{formatRelative(post.payload.postedAt)}</time>
          {post.payload.editedAt !== undefined && (
            <>
              <span className="sep">·</span>
              {/* Always visible: readers deserve to know it changed. */}
              <span className="post-edited" title={formatStamp(post.payload.editedAt)}>
                {strings.social.edited(formatShortDate(post.payload.editedAt))}
              </span>
            </>
          )}
        </span>
      </div>
      {/* The post menu, like the message menu: copy the caption is for all, edit
          and delete only for ours. */}
      {(post.sender === me || (post.payload.caption ?? "") !== "") && (
        <button
          type="button"
          className="post-more"
          aria-haspopup="menu"
          title={strings.social.postMenu}
          aria-label={strings.social.postMenu}
          onClick={(event) => accoes.onPostMenu(post, { x: event.clientX, y: event.clientY })}
        >
          …
        </button>
      )}
    </header>
  )
}

/** The body of a post, inside the provider that lets it ask members for missing photos (S5). */
export function CorpoDaPublicacao({
  post,
  fonte,
  accoes,
  previsao,
}: {
  post: ChatMessage
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
  previsao?: { ligada: boolean; movimentoReduzido: boolean } | undefined
}): React.JSX.Element {
  return (
    <AnexosDoItem.Provider value={{ channel: post.channel, alvo: post.payload.id ?? "", lista: post.payload.media ?? [] }}>
      <PostBody
        payload={post.payload}
        activeTag={accoes.activeTag}
        onTagClick={accoes.onTagClick}
        onOpenImage={accoes.onOpenImage}
        apuramento={fonte.apuramentos.get(post.payload.id ?? "")}
        nameFor={fonte.nameFor}
        onVotar={(opcao) => accoes.votar(post, opcao)}
        semCorte
        previsao={previsao}
      />
    </AnexosDoItem.Provider>
  )
}

/** The List card: header, body, thumbs and flat comments, and the support details. */
export function CartaoDaPublicacao({
  post,
  fonte,
  accoes,
}: {
  post: ChatMessage
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
}): React.JSX.Element {
  const donations = donationsOf(fonte.directory.get(post.sender))
  return (
    <article className="card post">
      <CabecalhoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
      <CorpoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
      <PostEngagement
        engagement={fonte.engagement.get(post.payload.id ?? "") ?? NO_ENGAGEMENT}
        directory={fonte.directory}
        me={fonte.me}
        nameFor={fonte.nameFor}
        onReagir={(emoji) => accoes.reagir(post, emoji)}
        onComment={(body) => accoes.comment(post, body)}
        onDeleteComment={(id) => accoes.deleteComment(post, id)}
      />
      {donations.length > 0 && (
        <details className="support">
          <summary>{strings.social.support}</summary>
          <ul>
            {donations.map((entry, index) => (
              // Text, never a link. A click-through would tell a payment
              // provider who is reading whose posts.
              <li key={index}>
                <span className="donation-kind">{entry.kind}</span>
                <span className="donation-label">{entry.label}</span>
                <code>{entry.value}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}
