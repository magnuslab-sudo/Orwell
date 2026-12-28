import { useMemo, useState, useSyncExternalStore } from "react"
import {
  bytesQueAindaCabem,
  dobrarSalaDeFeed,
  mayDeleteRoomPost,
  PUBLIC_POST_PAYLOAD_MAX_BYTES,
  publicacoesDaSala,
  type EntradaDaSala,
  type PoderDaEquipa,
} from "@enclave/client-core"
import type { RichDoc } from "@enclave/protocol"
import { useBridge } from "../../App.js"
import type { Profile } from "../../bridge.js"
import type { ChatMessage, MediaItem } from "../../types.js"
import { Button } from "../../components/Button.js"
import { EmptyState } from "../../components/EmptyState.js"
import { RoomGlyph } from "../../components/SidebarIcons.js"
import { Lightbox } from "../../components/Lightbox.js"
import { useToast } from "../../components/Toast.js"
import { useConfirmar } from "../../hooks/useConfirmar.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import { ImageIcon, LockIcon } from "../../icons.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { prepararImagem } from "../../lib/compressao/index.js"
import { IMAGE_BUDGETS, orcamentoDaImagem, type ImageBudget } from "../../lib/images.js"
import { textoSimples } from "../../lib/editorRico/modelo.js"
import { emptyRoomPostDraft, RoomPostDrafts } from "../../lib/roomPostDrafts.js"
import { copiarTexto } from "../../lib/copiar.js"
import { ligacaoDaMensagem } from "../../lib/ligacaoDaMensagem.js"
import { itensDoMenuDaPublicacao } from "../../lib/menuDaPublicacao.js"
import { CampoDoTitulo } from "./CampoDoTitulo.js"
import { leituraParaEnviar } from "../../lib/editorRico/publicar.js"
import { extractTags, serverOf } from "../../lib/format.js"
import { guardarVista, lerVista, type VistaDoFeed } from "../../lib/vistaDoFeed.js"
import { apurar, fechosDe, votacaoDe, votosDe, type Apuramento } from "../../lib/votacoes.js"
import { strings, traduzirErro } from "../../strings.js"
import { ContextMenu } from "../overlays/ContextMenu.js"
import { EditorRico } from "./EditorRico.js"
import { engagementOf } from "./engagement.js"
import { FeedFoco, useSelecionada } from "./FeedFoco.js"
import { FeedGrelha } from "./FeedGrelha.js"
import { FeedLista } from "./FeedLista.js"
import { FeedTelemovel } from "./FeedTelemovel.js"
import type { AccoesDoFeed, FonteDoFeed } from "./fonteDoFeed.js"
import { SeletorDeVista } from "./SeletorDeVista.js"
import { usePostActions } from "./usePostActions.js"

/** Photos in one room post: the same cap as a feed post. */
const IMAGENS_MAX_SALA = 4

/**
 * The budget of one photo in a post of the official community (1.4.13): what the
 * signed event still holds, never more than a feed photo. The MLS budget
 * (`orcamentoDaImagem`) is 400 KB per photo, four times the whole public event,
 * so every photo made a post the server refuses.
 */
function publicPhotoBudget(used: number): ImageBudget | null {
  const room = bytesQueAindaCabem(used, "image/webp", PUBLIC_POST_PAYLOAD_MAX_BYTES)
  if (room <= 0) return null
  const { post } = IMAGE_BUDGETS
  return { ...post, maxBytes: Math.min(post.maxBytes, room), maxBytesAnimado: Math.min(post.maxBytesAnimado, room) }
}

/** What a public post's text already takes in the signed body: UTF-8 bytes, caption, formatting and tags. */
function publicTextBytes(doc: RichDoc): number {
  return new TextEncoder().encode(JSON.stringify({ ...leituraParaEnviar(doc), tags: extractTags(textoSimples(doc)) })).length
}

/**
 * A community feed room (feed plan, section 12; slice J): the second host of
 * the feed views, next to `Social`. The SOURCE is the room: its posts, the
 * channel's reactions and comments, and the staff acts (pins, hidden posts,
 * locked comments), folded on this device and judged against the room
 * permissions, failing closed (`dobrarSalaDeFeed`).
 *
 * A feed room has no plain chat: only posts and their conversations.
 */
export function SalaDeFeed({
  channel,
  room,
  nome,
  messages,
  me,
  nameFor,
  directory,
  pode,
  podePublicar,
  publica = false,
  carregarAntigas,
  drafts,
}: {
  channel: string
  room: string
  nome: string
  /** The whole channel: posts, reactions, comments, staff acts. */
  messages: ChatMessage[]
  me: string | null
  nameFor: (address: string) => string
  directory: Map<string, Profile>
  /** The room permissions of an address: `fixar` and `moderar`. Unknown is no. */
  pode: (quem: string, poder: PoderDaEquipa) => boolean
  podePublicar: boolean
  publica?: boolean
  carregarAntigas?: () => void
  /** The drafts of every feed room, held by the shell: a room change keeps each one in its place (L-2). */
  drafts?: RoomPostDrafts
}): React.JSX.Element {
  const bridge = useBridge()
  const toast = useToast()
  const confirmar = useConfirmar()
  const telemovel = useTelemovel()
  const [vista, setVista] = useState<VistaDoFeed>(() => lerVista(me))
  const [ownDrafts] = useState(() => new RoomPostDrafts())
  const store = drafts ?? ownDrafts
  const draftKey = `${channel}\u0000${room}`
  const { doc, images: imagens, title: titulo, publishing: aPublicar } = useSyncExternalStore(
    store.subscribe,
    () => store.get(draftKey),
    () => store.get(draftKey),
  )
  const [aPreparar, setAPreparar] = useState(false)
  const { prefs } = usePrefs()
  const [zoom, setZoom] = useState<MediaItem | null>(null)
  const [menu, setMenu] = useState<{ post: ChatMessage; at: { x: number; y: number } } | null>(null)

  const entradas = messages as unknown as EntradaDaSala[]
  const estado = useMemo(() => dobrarSalaDeFeed(entradas, pode), [entradas, pode])
  const posts = useMemo(
    () => publicacoesDaSala(entradas, room, estado, { veEscondidas: me !== null && pode(me, "moderar") }) as unknown as ChatMessage[],
    [entradas, room, estado, me, pode],
  )
  const engagement = useMemo(() => engagementOf(messages, me), [messages, me])
  const apuramentos = useMemo(() => {
    const fechos = fechosDe(messages)
    const escolhas = votosDe(messages, fechos)
    const porPublicacao = new Map<string, Apuramento>()
    for (const publicacao of posts) {
      const votacao = votacaoDe(publicacao.payload)
      const id = publicacao.payload.id
      if (votacao && id) porPublicacao.set(id, apurar(escolhas.get(id), votacao.options.length, me, fechos.get(id) ?? null))
    }
    return porPublicacao
  }, [messages, posts, me])
  const { vote, reagir, comment, deleteComment, votar } = usePostActions(engagement, apuramentos)

  const fonte: FonteDoFeed = {
    tipo: "sala",
    semInteracoes: publica,
    posts,
    engagement,
    apuramentos,
    me,
    nameFor,
    directory,
    comentariosAbertos: (post) => !estado.comentariosFechados.has(post.payload.id ?? ""),
    mayDelete: (post) => mayDelete(post),
  }
  const { selecionada, selecionar } = useSelecionada(posts)
  const accoes: AccoesDoFeed = {
    vote,
    reagir,
    comment,
    deleteComment,
    votar,
    onPostMenu: (post, at) => setMenu({ post, at }),
    onOpenImage: setZoom,
    activeTag: null,
    onTagClick: () => {},
  }

  /**
   * Photos for a room post: metadata always stripped, resized and re-encoded
   * unless "Send originals" is on, each within what the post still has room
   * for (the same rules and helpers as the feed composer).
   */
  const juntarImagens = async (escolhidas: File[]): Promise<void> => {
    const espaco = IMAGENS_MAX_SALA - imagens.length
    if (espaco <= 0 || escolhidas.length === 0) return
    setAPreparar(true)
    try {
      const cap = publica ? PUBLIC_POST_PAYLOAD_MAX_BYTES : undefined
      let gasto = (publica ? publicTextBytes(doc) : JSON.stringify(textoSimples(doc)).length) + imagens.reduce((total, inline) => total + inline.length, 0)
      const novas: string[] = []
      for (const ficheiro of escolhidas.slice(0, espaco)) {
        const budget = publica ? publicPhotoBudget(gasto) : orcamentoDaImagem(ficheiro, gasto, IMAGE_BUDGETS.post)
        if (budget === null) {
          toast(strings.social.imagesNoRoom, "error")
          break
        }
        const imagem = await prepararImagem(ficheiro, budget, { original: prefs.enviarOriginais })
        const mediaType = imagem.dataUrl.slice(5, imagem.dataUrl.indexOf(";")) || "image/*"
        if (imagem.bytes > bytesQueAindaCabem(gasto, mediaType, cap)) {
          toast(strings.social.imagesNoRoom, "error")
          break
        }
        gasto += imagem.dataUrl.length
        novas.push(imagem.dataUrl)
      }
      if (novas.length > 0) store.change(draftKey, ({ images }) => ({ images: [...images, ...novas].slice(0, IMAGENS_MAX_SALA) }))
    } catch (erro) {
      toast(traduzirErro(erro), "error")
    } finally {
      setAPreparar(false)
    }
  }

  const publicar = (): void => {
    const leitura = leituraParaEnviar(doc)
    const tituloLimpo = titulo.trim()
    if ((!leitura.caption && imagens.length === 0) || aPublicar || aPreparar || !bridge.channels.postNaSala) return
    store.change(draftKey, () => ({ publishing: true }))
    const media = imagens.map((inline, indice) => ({ inline, name: `imagem-${indice + 1}`, mediaType: inline.slice(5, inline.indexOf(";")) || "image/*" }))
    void bridge.channels
      .postNaSala(channel, room, leitura.caption, extractTags(textoSimples(doc)), {
        ...(leitura.rich ? { rich: leitura.rich } : {}),
        ...(media.length > 0 ? { media } : {}),
        ...(tituloLimpo ? { title: tituloLimpo } : {}),
      })
      .then(() => store.change(draftKey, () => emptyRoomPostDraft()))
      .catch((erro: Error) => {
        store.change(draftKey, () => ({ publishing: false }))
        toast(traduzirErro(erro), "error")
      })
  }

  const accaoDaEquipa = (post: ChatMessage, accao: Parameters<NonNullable<typeof bridge.channels.accaoNaSalaDeFeed>>[3]): void => {
    const alvo = post.payload.id
    if (!alvo) return
    void bridge.channels.accaoNaSalaDeFeed?.(channel, room, alvo, accao).catch((erro: Error) => toast(traduzirErro(erro), "error"))
  }

  /** The author, or whoever moderates this room (the founder always does). The receivers judge it again. */
  const mayDelete = (post: ChatMessage): boolean => bridge.channels.deletePostInRoom !== undefined && mayDeleteRoomPost(post, me, pode)

  const deletePost = (post: ChatMessage): void => {
    const target = post.payload.id
    if (!target || !bridge.channels.deletePostInRoom) return
    void confirmar({
      titulo: strings.social.deleteTitle,
      corpo: strings.social.deleteConfirm,
      verbo: strings.social.deleteAction,
      destructive: true,
    })
      .then(async (yes) => {
        if (!yes) return
        await bridge.channels.deletePostInRoom?.(channel, room, target)
        toast(strings.social.deleted)
      })
      .catch((error: Error) => toast(traduzirErro(error), "error"))
  }

  const vistaEfectiva: VistaDoFeed = telemovel ? "lista" : vista
  const vazia = posts.length === 0

  return (
    <main className="main sala-de-feed">
      <header className="topbar feed-topo">
        {/* The room's glyph before its name, as the conversation header and the room list draw it. */}
        <span className="topbar-glifo" aria-hidden="true">
          <RoomGlyph kind="text" layout="feed" size={20} />
        </span>
        <h1>{nome}</h1>
        {!publica && (
          <span className="sealed" title={strings.feed.salaQuemVe}>
            <LockIcon size={13} />
            {strings.feed.salaDeFeed}
          </span>
        )}
        {!telemovel && (
          <SeletorDeVista
            vista={vista}
            onVista={(nova) => {
              setVista(nova)
              guardarVista(me, nova)
            }}
          />
        )}
      </header>
      <div className={`feed vista-${vistaEfectiva}`}>
        {publica && <p className="hint">{strings.feed.publicRoomNotice}</p>}
        {carregarAntigas && <button className="link-button" type="button" onClick={carregarAntigas}>{strings.social.olderPosts}</button>}
        {podePublicar && bridge.channels.postNaSala && (
          <section className="card composer-card">
            {/* The title (1.4.16, F20): the same field as the personal feed's composer. */}
            <CampoDoTitulo valor={titulo} onValor={(title) => store.change(draftKey, () => ({ title }))} desligado={aPublicar} />
            <EditorRico
              doc={doc}
              onDoc={(proximo) => store.change(draftKey, () => ({ doc: proximo }))}
              rotulo={strings.feed.escreverNaSala(nome)}
              onKeyDown={(evento) => {
                if (evento.key === "Enter" && (evento.ctrlKey || evento.metaKey)) {
                  evento.preventDefault()
                  publicar()
                }
              }}
            />
            {imagens.length > 0 && (
              <div className="draft-images">
                {imagens.map((src, indice) => (
                  <div key={indice} className="draft-image">
                    <img src={src} alt="" />
                    <button
                      type="button"
                      onClick={() => store.change(draftKey, ({ images }) => ({ images: images.filter((_, i) => i !== indice) }))}
                      title={strings.common.remove}
                      aria-label={strings.common.remove}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="composer-actions">
              {imagens.length < IMAGENS_MAX_SALA && (
                <label className="ghost file icon-only" data-tip={strings.social.attachImage}>
                  <ImageIcon size={17} />
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    aria-label={strings.social.attachImage}
                    disabled={aPreparar || aPublicar}
                    onChange={(evento) => {
                      void juntarImagens([...(evento.target.files ?? [])])
                      evento.target.value = ""
                    }}
                  />
                </label>
              )}
              <span className="hint">{strings.social.ctrlEnter}</span>
              <Button variant="primary" disabled={aPublicar || aPreparar || (textoSimples(doc).trim() === "" && imagens.length === 0)} onClick={publicar}>
                {aPublicar ? strings.social.publishing : strings.social.publish}
              </Button>
            </div>
          </section>
        )}
        {vazia ? (
          <EmptyState title={strings.feed.salaVaziaTitulo} body={strings.feed.salaVaziaCorpo} />
        ) : vistaEfectiva === "foco" ? (
          <FeedFoco fonte={fonte} accoes={accoes} selecionada={selecionada} onSelecionar={selecionar} />
        ) : vistaEfectiva === "grelha" ? (
          <FeedGrelha
            fonte={fonte}
            accoes={accoes}
            onAbrir={(post) => {
              selecionar(post)
              setVista("foco")
            }}
          />
        ) : telemovel ? (
          <FeedTelemovel fonte={fonte} accoes={accoes} />
        ) : (
          <FeedLista fonte={fonte} accoes={accoes} />
        )}
      </div>

      {menu && (
        <ContextMenu
          at={menu.at}
          onClose={() => setMenu(null)}
          /* One menu for the profile, the feed and a feed room (1.4.16, F16): the staff entries,
             then Copy link (the room post is a message: its message link) and Copy text ‖ Delete. */
          items={itensDoMenuDaPublicacao(menu.post, {
            antes: [
              ...(!publica && me !== null && pode(me, "fixar")
                ? [
                    {
                      label: estado.fixadas.has(menu.post.payload.id ?? "") ? strings.feed.desafixar : strings.feed.fixar,
                      onSelect: () => accaoDaEquipa(menu.post, { pin: { pinned: !estado.fixadas.has(menu.post.payload.id ?? "") } }),
                    },
                  ]
                : []),
              ...(!publica && me !== null && pode(me, "moderar")
                ? [
                    {
                      label: estado.escondidas.has(menu.post.payload.id ?? "") ? strings.feed.mostrar : strings.feed.esconder,
                      onSelect: () =>
                        accaoDaEquipa(menu.post, { mod: { action: estado.escondidas.has(menu.post.payload.id ?? "") ? "unhide" : "hide" } }),
                    },
                    {
                      label: estado.comentariosFechados.has(menu.post.payload.id ?? "") ? strings.feed.abrirComentarios : strings.feed.fecharComentarios,
                      onSelect: () =>
                        accaoDaEquipa(menu.post, {
                          mod: { action: estado.comentariosFechados.has(menu.post.payload.id ?? "") ? "unlock-comments" : "lock-comments" },
                        }),
                    },
                  ]
                : []),
            ],
            ligacao:
              me !== null && menu.post.payload.id
                ? ligacaoDaMensagem(serverOf(me), me, { channel: menu.post.channel, room, id: menu.post.payload.id })
                : null,
            copiar: copiarTexto,
            avisar: toast,
            ...(mayDelete(menu.post) ? { onApagar: () => deletePost(menu.post) } : {}),
          })}
        />
      )}
      {zoom && <Lightbox item={zoom} onClose={() => setZoom(null)} />}
    </main>
  )
}
