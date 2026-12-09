import { useId, useMemo, useState } from "react"
import type { RichDoc } from "@enclave/protocol"
import type { Profile } from "../../bridge.js"
import type { ChatMessage, MediaItem } from "../../types.js"
import { useMedia } from "../../hooks/useMedia.js"
import { EmptyState } from "../../components/EmptyState.js"
import { formatRelative, formatStamp, nomeEmFalta } from "../../lib/format.js"
import { strings } from "../../strings.js"
import { postTitleOf } from "../social/postTitle.js"
import { caixaDoItem, disporFilas } from "../../lib/filasJustificadas.js"
import { racioDoItem } from "../../components/MidiaEmFilas.js"
import { useLargura } from "../../hooks/useLargura.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import { formatarDuracao } from "../../lib/videos.js"
import { formaDoTexto } from "../social/formaDoTexto.js"
import { LadrilhoDeTexto } from "../social/LadrilhoDeTexto.js"
import { imagensDaPublicacao } from "../social/tipoDaPublicacao.js"
import { CabecaDoPerfil } from "./CabecaDoPerfil.js"
import { SobreDoPerfil } from "./SobreDoPerfil.js"

/**
 * The picture of a post in the profile grid: the first image in the post and,
 * if there is no image, the one from the link card.
 *
 * The link thumbnail came inside the message, saved by whoever posted, no
 * request to the site here. A post with neither is a text tile.
 */
function rowThumbOf(payload: ChatMessage["payload"]): MediaItem | undefined {
  // An image in the media store (Task 10) counts like the others: its thumbnail is shown.
  // Pictures only: a PDF or another file is never drawn as an image (it gets a text tile).
  const cover = payload.media?.find(
    (item) => !item.evicted && (item.inline || item.url || item.ref) && (!item.mediaType || item.mediaType.startsWith("image/")),
  )
  if (cover) return cover
  // A card thumbnail: as text (live) or `{ ref }` (from the vault, in the media store).
  for (const link of payload.links ?? []) {
    const miniatura: unknown = link.thumbnail
    if (typeof miniatura === "string" && miniatura) return { inline: miniatura }
    const ref = typeof miniatura === "object" && miniatura !== null ? (miniatura as { ref?: unknown }).ref : undefined
    if (typeof ref === "string") return { ref }
  }
  return undefined
}

/** The thumbnail of a tile: the `inline`, or the store thumbnail. Without bytes, `vazio`. */
function Capa({ item, className, vazio }: { item: MediaItem | undefined; className?: string; vazio: React.ReactNode }): React.JSX.Element {
  const { src } = useMedia(item ?? {}, { visivel: item !== undefined, tamanho: "mini" })
  if (!src) return <>{vazio}</>
  return <img {...(className ? { className } : {})} src={src} alt="" loading="lazy" />
}

/**
 * A profile, yours: who you are, and what you posted.
 *
 * Draws the same head (`CabecaDoPerfil`) and the same two tabs
 * (`PublicacoesDoPerfil`) as another person's page, so "as others see it" is
 * true by construction.
 *
 * **There is no profile editing here, and it is deliberate.** The "Edit
 * profile" button enters through the `action` slot, which only your own screen
 * fills; "Edit About" appears only with `onGuardarSobre`, which only your own
 * screen passes. Another person's profile passes neither, so there is no path
 * to edit: not a condition you can forget to write, an absence.
 */
export function ProfileBody({
  profile,
  address,
  posts,
  onOpenPost,
  labels,
  empty,
  note,
  action,
  depoisDaCabeca,
  amigos,
  onGuardarSobre,
}: {
  /** Absent when nothing from this person reached this device. */
  profile: Profile | undefined
  address: string | null
  posts: ChatMessage[]
  onOpenPost: (post: ChatMessage) => void
  /** What changes between your own profile and another person's: just the words. */
  labels: { posts: string }
  empty: { title: string; body: string; action?: { label: string; onClick: () => void } | undefined }
  /** An honest note in the identity column, when there is something to flag. */
  note?: string | undefined
  /** On the head's button row. See the paragraph on editing, above. */
  action?: React.ReactNode
  /**
   * Between the head and the tabs. Only your own profile fills it (with
   * "Channels I founded"), by the same rule as `action`.
   */
  depoisDaCabeca?: React.ReactNode
  /** How many friends you have, when the host knows. */
  amigos?: number | undefined
  /** Save the About page. Only your own profile passes it. */
  onGuardarSobre?: ((doc: RichDoc | null) => Promise<void>) | undefined
}): React.JSX.Element {
  const displayName = profile?.displayName || nomeEmFalta(address ?? undefined)
  // The sheet shows the portrait ORIGINAL (design §8); the lists, the thumbnail.
  const retrato = useMedia({ ...(profile?.avatarRef ? { ref: profile.avatarRef } : {}) }, { visivel: true, tamanho: "original" })
  const cara = retrato.src ?? profile?.avatarDataUrl

  return (
    <>
      <CabecaDoPerfil
        address={address}
        nome={displayName}
        profile={profile}
        retrato={cara}
        nivel="h2"
        publicacoes={posts.length}
        amigos={amigos}
        nota={note ? <p className="field-note">{note}</p> : undefined}
        accoes={action}
      />

      {depoisDaCabeca}

      <PublicacoesDoPerfil
        posts={posts}
        onOpenPost={onOpenPost}
        rotulo={labels.posts}
        vazio={<EmptyState title={empty.title} body={empty.body} action={empty.action} />}
        sobre={
          <SobreDoPerfil
            about={profile?.about}
            vazio={onGuardarSobre ? strings.profile.aboutEmptyOwn : strings.profile.semSobre}
            onGuardar={onGuardarSobre}
            extra={profile?.email ? <p className="profile-contact">{profile.email}</p> : undefined}
          />
        }
      />
    </>
  )
}

type Separador = "publicacoes" | "sobre"

/**
 * The two tabs of a profile (approved mockup, 12/2026): Posts and About. No
 * tabs by type and no Media tab: every post sits in one grid, photos and
 * videos in their own shape, text posts as tiles among them.
 *
 * Used by your own profile and by another person's page. Arrow keys move
 * between the tabs, as the ARIA tab pattern asks.
 */
export function PublicacoesDoPerfil({
  posts,
  onOpenPost,
  rotulo,
  sobre,
  vazio,
  antes,
  inicial = "publicacoes",
  rotuloDosSeparadores = strings.profile.tabsLabel,
}: {
  posts: ChatMessage[]
  onOpenPost: (post: ChatMessage) => void
  /** The accessible name of the grid: "Posts by Ana". */
  rotulo: string
  /** The About page. Absent: there is no About tab. */
  sobre?: React.ReactNode
  /** What the Posts tab says with no posts. */
  vazio?: React.ReactNode
  /** Above the grid, in the Posts tab (the sync note on another person's page). */
  antes?: React.ReactNode
  /** The tab that opens first. */
  inicial?: Separador | undefined
  /** The accessible name of the tab list: "Sections of Ana's profile". */
  rotuloDosSeparadores?: string | undefined
}): React.JSX.Element {
  const prefixo = useId()
  const [escolhido, setEscolhido] = useState<Separador | null>(null)
  const separador: Separador = sobre === undefined ? "publicacoes" : (escolhido ?? inicial)
  const separadores: { id: Separador; rotulo: string }[] = [
    { id: "publicacoes", rotulo: strings.profile.postsTab },
    ...(sobre !== undefined ? [{ id: "sobre" as const, rotulo: strings.profile.sobre }] : []),
  ]
  const aoTeclar = (evento: React.KeyboardEvent<HTMLDivElement>): void => {
    const passo = evento.key === "ArrowRight" ? 1 : evento.key === "ArrowLeft" ? -1 : 0
    if (passo === 0) return
    evento.preventDefault()
    const actual = separadores.findIndex((item) => item.id === separador)
    const seguinte = separadores[(actual + passo + separadores.length) % separadores.length]
    if (!seguinte) return
    setEscolhido(seguinte.id)
    document.getElementById(`${prefixo}-sep-${seguinte.id}`)?.focus()
  }

  return (
    <>
      <div className="perfil-separadores" role="tablist" aria-label={rotuloDosSeparadores} onKeyDown={aoTeclar}>
        {separadores.map((item) => (
          <button
            key={item.id}
            id={`${prefixo}-sep-${item.id}`}
            type="button"
            role="tab"
            aria-selected={item.id === separador}
            aria-controls={`${prefixo}-painel`}
            tabIndex={item.id === separador ? 0 : -1}
            className={item.id === separador ? "perfil-separador on" : "perfil-separador"}
            onClick={() => setEscolhido(item.id)}
          >
            {item.rotulo}
          </button>
        ))}
      </div>

      <div id={`${prefixo}-painel`} role="tabpanel" className="profile-painel" aria-labelledby={`${prefixo}-sep-${separador}`}>
        {separador === "sobre" ? (
          sobre
        ) : (
          <>
            {antes}
            {posts.length === 0 ? vazio : <GrelhaDoPerfil posts={posts} onOpenPost={onOpenPost} rotulo={rotulo} />}
          </>
        )}
      </div>
    </>
  )
}

/** Target row height of the profile grid. Gap: 8 px on a wide screen, 4 px on the phone (mockup). */
const ALVO_DO_PERFIL = 220

/**
 * Every post in justified rows (approved mockup, 08/12/2026 and 12/2026): a
 * photo or a video whole, in its own ratio; a very tall or very wide one in a
 * bounded box, letterboxed. A text post is a tile among them, its shape picked
 * by its content (`formaDoTexto`). Only a video carries a badge, with its
 * duration. A tile opens the post.
 */
export function GrelhaDoPerfil({
  posts,
  onOpenPost,
  rotulo,
}: {
  posts: ChatMessage[]
  onOpenPost: (post: ChatMessage) => void
  rotulo: string
}): React.JSX.Element {
  const [ref, largura] = useLargura(900)
  const telemovel = useTelemovel()
  const intervalo = telemovel ? 4 : 8
  const capas = useMemo(
    () =>
      posts.map((post) => {
        const media = post.payload.media ?? []
        const video = media.find((item) => (item.mediaType ?? "").startsWith("video/") && item.partes !== undefined)
        // A photo whose bytes the vault let go keeps its tile, with the post name on it (never a hole).
        const item = video ?? rowThumbOf(post.payload) ?? imagensDaPublicacao(post.payload)[0] ?? post.payload.media?.find((m) => m.evicted)
        // No picture: a text tile, in the shape its words pick.
        const racio = item ? racioDoItem(item) : formaDoTexto(post.payload, post.sender).racio
        return { post, item, video: video !== undefined, racio }
      }),
    [posts],
  )
  const filas = useMemo(
    () => disporFilas(capas.map((capa, i) => ({ id: String(i), racio: capa.racio })), largura, ALVO_DO_PERFIL, intervalo),
    [capas, largura, intervalo],
  )
  return (
    <div ref={ref} className="post-grid filas-do-perfil" role="list" aria-label={rotulo} style={{ gap: intervalo }}>
      {filas.map((fila, f) => (
        <div key={f} className="fila" role="none" style={{ gap: intervalo }}>
          {fila.itens.map((disposto) => {
            const capa = capas[Number(disposto.id)] as (typeof capas)[number]
            const { post } = capa
            const caixa = caixaDoItem(disposto.racio)
            const contagem = post.payload.media?.length ?? 0
            const nome = `${postTitleOf(post.payload)} · ${formatStamp(post.payload.postedAt)}`
            const estilo = fila.incompleta ? { flex: "none", width: `${(disposto.largura / largura) * 100}%` } : { flex: `${caixa} 1 0` }
            if (!capa.item) {
              return (
                <div key={post.payload.id} role="listitem" className="fila-celula" style={estilo}>
                  <div className="post-tile post-tile-texto" style={{ aspectRatio: String(caixa) }}>
                    <LadrilhoDeTexto post={post} meta={formatRelative(post.payload.postedAt)} escondido />
                    <button type="button" className="post-tile-abrir" aria-label={nome} title={strings.profile.openPost} onClick={() => onOpenPost(post)} />
                  </div>
                </div>
              )
            }
            const miniatura: MediaItem | undefined = capa.video ? (typeof capa.item.poster === "string" ? { inline: capa.item.poster } : undefined) : capa.item
            return (
              <div key={post.payload.id} role="listitem" className="fila-celula" style={estilo}>
                <button type="button" className="post-tile" style={{ aspectRatio: String(caixa) }} title={strings.profile.openPost} onClick={() => onOpenPost(post)}>
                  <Capa item={miniatura} vazio={<span className="post-tile-sem-imagem">{postTitleOf(post.payload)}</span>} />
                  {capa.video && (
                    <span className="post-tile-video" aria-hidden="true">
                      {formatarDuracao(capa.item.duration ?? 0)}
                    </span>
                  )}
                  {/* Only from the second on: a "1" on top of each tile would be noise. */}
                  {contagem > 1 && (
                    <span className="post-tile-contagem" aria-hidden="true">
                      {contagem}
                    </span>
                  )}
                  <span className="sr-only">{nome}</span>
                </button>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
