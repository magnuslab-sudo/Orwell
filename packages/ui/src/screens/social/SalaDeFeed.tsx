import { useMemo, useState } from "react"
import { bytesQueAindaCabem, dobrarSalaDeFeed, publicacoesDaSala, type EntradaDaSala, type PoderDaEquipa } from "@enclave/client-core"
import type { RichDoc } from "@enclave/protocol"
import { useBridge } from "../../App.js"
import type { Profile } from "../../bridge.js"
import type { ChatMessage, MediaItem } from "../../types.js"
import { Button } from "../../components/Button.js"
import { EmptyState } from "../../components/EmptyState.js"
import { Lightbox } from "../../components/Lightbox.js"
import { useToast } from "../../components/Toast.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import { ImageIcon, LockIcon } from "../../icons.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { prepararImagem } from "../../lib/compressao/index.js"
import { IMAGE_BUDGETS, orcamentoDaImagem } from "../../lib/images.js"
import { textoSimples, vazio } from "../../lib/editorRico/modelo.js"
import { copiarTexto } from "../../lib/copiar.js"
import { leituraParaEnviar } from "../../lib/editorRico/publicar.js"
import { extractTags } from "../../lib/format.js"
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
}): React.JSX.Element {
  const bridge = useBridge()
  const toast = useToast()
  const telemovel = useTelemovel()
  const [vista, setVista] = useState<VistaDoFeed>(() => lerVista(me))
  const [doc, setDoc] = useState<RichDoc>(vazio())
  const [aPublicar, setAPublicar] = useState(false)
  /** The photos of the draft, compressed, as data URLs (the same path as the feed composer). */
  const [imagens, setImagens] = useState<string[]>([])
  const [aPreparar, setAPreparar] = useState(false)
  const { prefs } = usePrefs()
  const [zoom, setZoom] = useState<MediaItem | null>(null)
  const [menu, setMenu] = useState<{ post: ChatMessage; at: { x: number; y: number } } | null>(null)

  const entradas = messages as unknown as EntradaDaSala[]
  const estado = useMemo(() => dobrarSalaDeFeed(entradas, pode), [entradas, pode])
  const souEquipa = me !== null && (pode(me, "moderar") || pode(me, "fixar"))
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
    posts,
    engagement,
    apuramentos,
    me,
    nameFor,
    directory,
    comentariosAbertos: (post) => !estado.comentariosFechados.has(post.payload.id ?? ""),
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
      let gasto = JSON.stringify(textoSimples(doc)).length + imagens.reduce((total, inline) => total + inline.length, 0)
      const novas: string[] = []
      for (const ficheiro of escolhidas.slice(0, espaco)) {
        const imagem = await prepararImagem(ficheiro, orcamentoDaImagem(ficheiro, gasto, IMAGE_BUDGETS.post), { original: prefs.enviarOriginais })
        const mediaType = imagem.dataUrl.slice(5, imagem.dataUrl.indexOf(";")) || "image/*"
        if (imagem.bytes > bytesQueAindaCabem(gasto, mediaType)) {
          toast(strings.social.imagesNoRoom, "error")
          break
        }
        gasto += imagem.dataUrl.length
        novas.push(imagem.dataUrl)
      }
      if (novas.length > 0) setImagens((actuais) => [...actuais, ...novas].slice(0, IMAGENS_MAX_SALA))
    } catch (erro) {
      toast(traduzirErro(erro), "error")
    } finally {
      setAPreparar(false)
    }
  }

  const publicar = (): void => {
    const leitura = leituraParaEnviar(doc)
    if ((!leitura.caption && imagens.length === 0) || aPublicar || aPreparar || !bridge.channels.postNaSala) return
    setAPublicar(true)
    const media = imagens.map((inline, indice) => ({ inline, name: `imagem-${indice + 1}`, mediaType: inline.slice(5, inline.indexOf(";")) || "image/*" }))
    void bridge.channels
      .postNaSala(channel, room, leitura.caption, extractTags(textoSimples(doc)), {
        ...(leitura.rich ? { rich: leitura.rich } : {}),
        ...(media.length > 0 ? { media } : {}),
      })
      .then(() => {
        setDoc(vazio())
        setImagens([])
      })
      .catch((erro: Error) => toast(traduzirErro(erro), "error"))
      .finally(() => setAPublicar(false))
  }

  const accaoDaEquipa = (post: ChatMessage, accao: Parameters<NonNullable<typeof bridge.channels.accaoNaSalaDeFeed>>[3]): void => {
    const alvo = post.payload.id
    if (!alvo) return
    void bridge.channels.accaoNaSalaDeFeed?.(channel, room, alvo, accao).catch((erro: Error) => toast(traduzirErro(erro), "error"))
  }

  const vistaEfectiva: VistaDoFeed = telemovel ? "lista" : vista
  const vazia = posts.length === 0

  return (
    <main className="main sala-de-feed">
      <header className="topbar feed-topo">
        <h1>{nome}</h1>
        <span className="sealed" title={strings.feed.salaQuemVe}>
          <LockIcon size={13} />
          {strings.feed.salaDeFeed}
        </span>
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
        {podePublicar && bridge.channels.postNaSala && (
          <section className="card composer-card">
            <EditorRico
              doc={doc}
              onDoc={setDoc}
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
                      onClick={() => setImagens((actuais) => actuais.filter((_, i) => i !== indice))}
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
          items={[
            ...(me !== null && pode(me, "fixar")
              ? [
                  {
                    label: estado.fixadas.has(menu.post.payload.id ?? "") ? strings.feed.desafixar : strings.feed.fixar,
                    onSelect: () => accaoDaEquipa(menu.post, { pin: { pinned: !estado.fixadas.has(menu.post.payload.id ?? "") } }),
                  },
                ]
              : []),
            ...(me !== null && pode(me, "moderar")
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
            {
              label: strings.chat.copyText,
              separatorBefore: souEquipa,
              onSelect: () => {
                void copiarTexto(menu.post.payload.caption ?? "")
                  .then(() => toast(strings.chat.textCopied))
                  .catch(() => toast(strings.common.copyFailed, "error"))
              },
            },
          ]}
        />
      )}
      {zoom && <Lightbox item={zoom} onClose={() => setZoom(null)} />}
    </main>
  )
}
