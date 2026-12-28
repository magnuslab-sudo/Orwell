import { RICH_TEXTO_MAX, youtubeIdOf } from "@enclave/protocol"
import { useEffect, useMemo, useRef, useState } from "react"
import { LinhaDoEstado } from "../../components/LinhaDoEstado.js"
import { copiarTexto } from "../../lib/copiar.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import {
  bytesQueAindaCabem,
  caracteresDeBase64,
  caracteresDeDataUrl,
  FICHEIRO_MAX_BYTES,
  VIDEO_NO_COFRE_MAX_CARACTERES,
} from "@enclave/client-core"
import { useBridge } from "../../App.js"
import type { ConnectionState, LinkCard, Profile } from "../../bridge.js"
import type { ChatMessage, MediaItem, OutgoingFile, SocialDraft } from "../../types.js"
import { Button } from "../../components/Button.js"
import { Enquadrar } from "../../components/Enquadrar.js"
import { ConnectionBanner } from "../../components/ConnectionBanner.js"
import { EmptyState } from "../../components/EmptyState.js"
import { Lightbox } from "../../components/Lightbox.js"
import { Modal } from "../../components/Modal.js"
import { useToast } from "../../components/Toast.js"
import { useConfirmar } from "../../hooks/useConfirmar.js"
import { useAskDiscard } from "../../hooks/useAskDiscard.js"
import { CropIcon, ImageIcon, LinkIcon, PaperclipIcon } from "../../icons.js"
import { colarImagens } from "../../lib/colar.js"
import { extensaoDe, formatarBytes, lerComoDataUrl, nomeSeguro } from "../../lib/ficheiros.js"
import { dataUrlParaBlob, podeEnquadrar } from "../../lib/enquadrar.js"
import {
  avisoDeAnimacaoPerdida,
  IMAGE_BUDGETS,
  orcamentoDaImagem,
  resumoDaReducao,
  type CompressedImage,
} from "../../lib/images.js"
import { ACEITA_VIDEO, formatarDuracao, lerVideo } from "../../lib/videos.js"
import { VideoIcon } from "../../components/VideoDaPublicacao.js"
import { extractTags, filterByTag, serverOf } from "../../lib/format.js"
import { ligacaoDaPublicacao } from "../../lib/ligacaoDaPublicacao.js"
import { itensDoMenuDaPublicacao } from "../../lib/menuDaPublicacao.js"
import { CampoDoTitulo } from "./CampoDoTitulo.js"
import { strings, traduzirErro } from "../../strings.js"
import { ContextMenu } from "../overlays/ContextMenu.js"
import { engagementOf } from "./engagement.js"
import { LinkDraft } from "./LinkDraft.js"
import { normaliseUrl } from "./fetchPreview.js"
import { primeiroEndereco } from "../../components/RichText.js"
import { apurar, fechosDe, votacaoDe, votosDe, type Apuramento } from "../../lib/votacoes.js"
import { usePostActions } from "./usePostActions.js"
import { FeedLista } from "./FeedLista.js"
import { EditorRico } from "./EditorRico.js"
import { EstadoDaCompressao, type ItemDaCompressao } from "../../components/EstadoDaCompressao.js"
import { prepararImagem, prepararVideo } from "../../lib/compressao/index.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { richDoPayload } from "./TextoRico.js"
import { caracteres, docDeTexto, textoSimples } from "../../lib/editorRico/modelo.js"
import { leituraParaEnviar } from "../../lib/editorRico/publicar.js"
import { FeedFoco, useSelecionada } from "./FeedFoco.js"
import { FeedGrelha } from "./FeedGrelha.js"
import { FaixaDeAmigos } from "./FaixaDeAmigos.js"
import { FeedTelemovel } from "./FeedTelemovel.js"
import { SeletorDeVista } from "./SeletorDeVista.js"
import { guardarVista, lerVista, type VistaDoFeed } from "../../lib/vistaDoFeed.js"
import { useTelemovel } from "../../hooks/useTelemovel.js"
import { chaveDaPublicacao, type AccoesDoFeed, type FonteDoFeed } from "./fonteDoFeed.js"

/**
 * How many files fit in a post.
 *
 * The protocol accepts ten attachments total and four images are already spoken
 * for. Four, not six like in conversation, for a reason outside the protocol: a
 * post stays in the vault of EVERYONE who follows, not just those in the
 * conversation. The cap that matters is still the bytes.
 */
const FICHEIROS_MAX_POST = 4

/**
 * How many images fit in a post.
 *
 * Four, like in conversation. The number was already here, hard-coded inside a
 * `slice`-and a `slice` by itself throws the fifth image away WITHOUT WARNING,
 * which actually started happening the day you could paste several at once. With
 * the name pulled out, there is a place to hang the refusal.
 */
const IMAGENS_MAX_POST = 4

/*
  No polls are created in the feed (12/2026): polls live only in polls rooms. An existing
  poll in a post keeps drawing and taking votes: removing what someone already said is
  worse than not offering the feature.
*/

/**
 * What to clear from the draft after a post goes out.
 *
 * Only the fields that still hold the posted value. A video takes seconds to go
 * out, and anyone who starts writing the next post in that time cannot lose what
 * they wrote when the previous one finishes. Lists are compared by reference: each
 * change to the draft creates a new list.
 */
export function limparPublicado(publicado: SocialDraft, atual: SocialDraft): Partial<SocialDraft> {
  const limpar: Partial<SocialDraft> = {}
  if (atual.caption === publicado.caption && atual.rich === publicado.rich) {
    limpar.caption = ""
    limpar.rich = undefined
  }
  if ((atual.title ?? "") === (publicado.title ?? "")) limpar.title = ""
  if (atual.images === publicado.images) limpar.images = []
  if (atual.files === publicado.files) limpar.files = []
  if (atual.links === publicado.links) limpar.links = []
  if (atual.video === publicado.video) limpar.video = undefined
  return limpar
}

/** The text of an edit, formatting included, to compare with what the post had. */
function textoDaEdicao(caption: string, rich: SocialDraft["rich"]): string {
  return JSON.stringify([caption, rich ?? null])
}

/** The draft as it was before an edit. Every field, also the ones it did not have: `onDraft` merges. */
function reporRascunho(resume: SocialDraft): Partial<SocialDraft> {
  return { title: "", files: [], video: undefined, rich: undefined, ...resume, editing: undefined }
}

export function Social({
  feed,
  messages = [],
  me,
  connection,
  connectionDetail,
  nameFor,
  directory,
  draft,
  onDraft,
  composeSignal,
  presenceFor,
  presenceHint,
  onUserMenu,
  onOpenProfile,
  circleSize = 0,
}: {
  feed: ChatMessage[]
  /**
   * The entire feed, not just the posts.
   *
   * Likes and comments are not state stored anywhere: they are messages like any
   * other, and the number appears from adding them up here. That is why the screen
   * needs the feed and not the already-folded feed-see `engagement.ts`.
   */
  messages?: ChatMessage[] | undefined
  me: string | null
  connection: ConnectionState
  connectionDetail: string | null
  nameFor: (sender: string) => string
  directory: Map<string, Profile>
  /** Owned by the shell so a tab switch never eats a half-written post. */
  draft: SocialDraft
  onDraft: (patch: Partial<SocialDraft>) => void
  /** "New post" anywhere in the app: focus the composer. */
  composeSignal?: number | undefined
  /** Presence per person, live or derived — the shell knows which. */
  presenceFor?: ((address: string) => "active" | "away" | "busy" | "idle") | undefined
  presenceHint?: string | undefined
  /** Right-click on an author: the shared person menu, owned by the shell.
   * The channel is the author's feed — a channel the two of us share. */
  onUserMenu?: ((address: string, at: { x: number; y: number }, channel: string) => void) | undefined
  /**
   * Click the author's name: open their profile.
   *
   * Replaced the click that copied the address. Reading a post and wanting to
   * know who wrote it are the same curiosity; copying an address is a task, and
   * it lives where tasks live, in the right-click menu.
   *
   * The channel comes along because it's the author's feed, a channel shared by
   * both of them, that's where the security number gets calculated.
   */
  onOpenProfile?: ((address: string, channel: string) => void) | undefined
  /*
    Friend requests no longer appear here. They were the fourth list, with a
    different label ("wants you to follow them") and no "Decline". They live in
    Pending, in the bell, in the chat, and in the profile sheet, all using the
    same card.
    */
  /** How many people's feeds this device actually holds. An empty feed means
   * something quite different at zero than it does at three. */
  circleSize?: number | undefined
}): React.JSX.Element {
  const bridge = useBridge()
  const toast = useToast()
  /** "Send originals" (Settings) decides what the compressor does with photos and videos. */
  const { prefs } = usePrefs()
  const confirmar = useConfirmar()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  /**
   * How much compression did to the images, stated in bytes.
   *
   * Separate from `note` because it's not a warning, just like in the chat box:
   * nothing went wrong, and drawing it in red next to refusals taught people to
   * ignore both.
   */
  const [reducao, setReducao] = useState<string | null>(null)
  /** A GIF that went still: not an error, like `reducao`. */
  const [avisoDoGif, setAvisoDoGif] = useState<string | null>(null)
  /**
   * The cover (the first image in the draft) framed at 16:10, matching the
   * frame of the feed and the profile thumbnails. Only the first one, because
   * it's the only one that always appears in that full frame: with two or more
   * images the feed divides the frame internally, and the profile thumbnail
   * shows the first one (`ProfileBody`).
   */
  const [capaAEnquadrar, setCapaAEnquadrar] = useState<Blob | null>(null)
  /** Sending the video, part by part, as the post goes out. */
  const [envioDoVideo, setEnvioDoVideo] = useState<{ feitas: number; de: number } | null>(null)
  /**
   * A post going out, from click to finish. Stored in a ref, not in state: two
   * Ctrl+Enter presses can arrive before React renders the `busy` flag, and
   * with a video it would post twice.
   */
  const aPublicar = useRef(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [zoom, setZoom] = useState<MediaItem | null>(null)
  /** "…" on one of my own posts: Editar / Apagar. */
  const [postMenu, setPostMenu] = useState<{ post: ChatMessage; at: { x: number; y: number } } | null>(null)
  /** Editing a published post: its id, plus the draft to restore afterwards. Kept in the draft: see `SocialDraft.editing`. */
  const editing = draft.editing ?? null
  const askDiscard = useAskDiscard()
  const captionRef = useRef<HTMLDivElement | null>(null)
  /** The current draft, for anyone finishing after the click (the `.then` of `publish`). */
  const rascunhoAgora = useRef(draft)
  rascunhoAgora.current = draft

  /** The chosen view, per account, on this device. See `lib/vistaDoFeed.ts`. */
  const [vista, setVistaGuardada] = useState<VistaDoFeed>(() => lerVista(me))
  useEffect(() => setVistaGuardada(lerVista(me)), [me])
  const escolherVista = (nova: VistaDoFeed): void => {
    setVistaGuardada(nova)
    guardarVista(me, nova)
  }
  /** At phone width the switcher steps aside; the stored desktop choice is kept. */
  const telemovel = useTelemovel()
  /** On the phone the composer is a sheet: open or closed. */
  const [folhaDeCompor, setFolhaDeCompor] = useState(false)
  // "New post" anywhere in the app lands here already focused, cursor in the editor (on the phone, in the sheet).
  useEffect(() => {
    if (composeSignal) setFolhaDeCompor(true)
  }, [composeSignal])
  useEffect(() => {
    if (composeSignal) captionRef.current?.focus()
  }, [composeSignal, folhaDeCompor])

  const { caption, images, links } = draft
  /** The edit has text that Save has not sent. */
  const edicaoMudou = editing !== null && editing.original !== textoDaEdicao(caption, draft.rich)
  const files = draft.files ?? []
  const video = draft.video
  /** The composer's formatted text: the draft's, or its caption read as plain paragraphs. */
  const docDoRascunho = useMemo(() => draft.rich ?? docDeTexto(caption), [draft.rich, caption])
  const longoDemais = caracteres(docDoRascunho) > RICH_TEXTO_MAX
  const draftTags = extractTags(caption)

  /**
   * The caption's link gets its card on its own (1.4.16, F14), as in the chat box.
   *
   * The first address in the caption becomes a link card in the draft, and
   * `LinkDraft` fetches it 700 ms after the last key, through the host. The
   * rule is the chat's: the writer fetches once, the card travels inside the
   * post, the reader never talks to the site. Publish before the fetch ends
   * sends the cold card with the address.
   *
   * One card follows the caption: as the address is typed, or changed, that
   * same card takes the new address (one card, one fetch, not one per letter).
   * The "x" takes it off and it stays off for that address. An edit changes
   * only the caption of a post that is out, so it makes no card.
   */
  const mesmoEndereco = (link: LinkCard, url: string): boolean => normaliseUrl(link.url) === normaliseUrl(url)
  const enderecoDaLegenda = useMemo(() => (editing ? null : primeiroEndereco(caption)), [caption, editing])
  /** The caption address whose card the person took off. */
  const [semCartao, setSemCartao] = useState<string | null>(null)
  /** The address of the card this box put in from the caption, while it is there. */
  const cartaoDaLegenda = useRef<string | null>(null)
  useEffect(() => {
    const alvo = enderecoDaLegenda !== null && enderecoDaLegenda !== semCartao ? enderecoDaLegenda : null
    const anterior = cartaoDaLegenda.current
    if (alvo === anterior) return
    const cartao = (url: string): LinkCard => ({ url, kind: youtubeIdOf(url) ? "video" : "link" })
    const indice = anterior === null ? -1 : links.findIndex((link) => mesmoEndereco(link, anterior))
    if (alvo !== null && links.some((link) => mesmoEndereco(link, alvo))) {
      // Already there, put in by hand or before a remount: the caption adopts it.
      cartaoDaLegenda.current = alvo
      if (indice >= 0 && !mesmoEndereco(links[indice]!, alvo)) onDraft({ links: links.filter((_, i) => i !== indice) })
      return
    }
    if (indice >= 0) {
      cartaoDaLegenda.current = alvo
      onDraft({ links: alvo === null ? links.filter((_, i) => i !== indice) : links.map((link, i) => (i === indice ? cartao(alvo) : link)) })
      return
    }
    if (alvo === null || links.length >= 4) {
      cartaoDaLegenda.current = null
      return
    }
    cartaoDaLegenda.current = alvo
    onDraft({ links: [...links, cartao(alvo)] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enderecoDaLegenda, semCartao])
  const shown = filterByTag(feed, activeTag)
  const engagement = useMemo(() => engagementOf(messages, me), [messages, me])

  /**
   * Vote, comment, delete a comment. These used to be written here; they moved
   * to `usePostActions` when the profile started opening posts with the same
   * buttons. The feed and profile call the same function, so they can't disagree
   * about what a second thumbs-up does.
   */
  /**
   * And the tally of each vote in the feed, by post id.
   *
   * One pass over the entire thread, not one per post: all votes come in the
   * same thread, and looping through it once per card meant looping through a
   * thirty-post feed thirty times. The options for each vote come from the post
   * they belong to, because it's their count that decides what is an out-of-place
   * vote, see `apurar`.
   */
  const apuramentos = useMemo(() => {
    const fechos = fechosDe(messages)
    const escolhas = votosDe(messages, fechos)
    const porPublicacao = new Map<string, Apuramento>()
    for (const publicacao of feed) {
      const votacao = votacaoDe(publicacao.payload)
      const id = publicacao.payload.id
      if (!votacao || !id) continue
      porPublicacao.set(id, apurar(escolhas.get(id), votacao.options.length, me, fechos.get(id) ?? null))
    }
    return porPublicacao
  }, [messages, feed, me])

  const { vote, reagir, comment, deleteComment, votar } = usePostActions(engagement, apuramentos)

  /** The friends feed of this account, as the SOURCE every view draws. See `fonteDoFeed.ts`. */
  const fonte: FonteDoFeed = {
    tipo: "amigos",
    posts: shown,
    engagement,
    apuramentos,
    me,
    nameFor,
    directory,
    presenceFor,
    presenceHint,
  }
  const { selecionada, selecionar } = useSelecionada(shown)
  /** On the phone, a friend in the strip scrolls to their latest card. */
  const irParaOCartao = (post: ChatMessage): void => {
    const chave = chaveDaPublicacao(post)
    const cartao = [...document.querySelectorAll<HTMLElement>("[data-cartao]")].find((el) => el.dataset.cartao === chave)
    cartao?.scrollIntoView({ block: "start", behavior: "smooth" })
  }
  /** A tile or a friend in the strip: that post, in Focus. Opening a post is not a choice of view: nothing is stored (as in a feed room). */
  const abrirEmFoco = (post: ChatMessage): void => {
    selecionar(post)
    setVistaGuardada("foco")
  }
  const accoes: AccoesDoFeed = {
    vote,
    reagir,
    comment,
    deleteComment,
    votar,
    onOpenProfile,
    onUserMenu,
    onPostMenu: (post, at) => setPostMenu({ post, at }),
    onOpenImage: setZoom,
    activeTag,
    onTagClick: (tag) => setActiveTag((current) => (current === tag ? null : tag)),
  }

  /**
   * The payload characters this post has already spent.
   *
   * Same count the chat input box does, for the same reason: a post goes through
   * the same thread and hits the same limit. It weighs more here, and it's worth
   * saying why, a post lives in the vault of everyone who follows it, not just
   * the vault of people in a chat.
   */
  const ocupadoNaPublicacao = useMemo(() => {
    let total = JSON.stringify(caption).length + JSON.stringify(links).length
    for (const inline of images) total += inline.length
    for (const ficheiro of files) total += ficheiro.dataUrl.length
    return total
  }, [caption, links, images, files])

  /**
   * Attach non-image files to a post.
   *
   * Everything that works in the chat works here, and the code is literally the
   * same, `bytesQueAindaCabem` from the core, `lerComoDataUrl` and `nomeSeguro`
   * from the library. A second implementation for the feed was the copy that gets
   * left behind the day we add a check.
   *
   * No compressor, like the chat: a PDF comes pre-compressed and a zip
   * recompressed gets bigger.
   */
  const addFiles = async (escolhidos: File[]): Promise<void> => {
    const espaço = FICHEIROS_MAX_POST - files.length
    if (espaço <= 0) {
      setNote(strings.social.filesFull(FICHEIROS_MAX_POST))
      return
    }
    setNote(null)
    setBusy(true)
    try {
      let gasto = ocupadoNaPublicacao
      const novos: OutgoingFile[] = []
      for (const file of escolhidos.slice(0, espaço)) {
        const mediaType = file.type || "application/octet-stream"
        const cabe = bytesQueAindaCabem(gasto, mediaType)
        if (cabe <= 0) {
          setNote(strings.social.fileNoRoom)
          break
        }
        if (file.size > cabe) {
          setNote(strings.social.fileTooBig(nomeSeguro(file.name), formatarBytes(cabe)))
          break
        }
        const dataUrl = await lerComoDataUrl(file)
        gasto += caracteresDeDataUrl(file.size, mediaType)
        novos.push({ dataUrl, name: file.name, mediaType, bytes: file.size })
      }
      if (novos.length > 0) onDraft({ files: [...files, ...novos].slice(0, FICHEIROS_MAX_POST) })
    } catch {
      setNote(strings.social.fileUnreadable)
    } finally {
      setBusy(false)
    }
  }

  /**
   * Attach images to a post.
   *
   * **Compressed before encryption**, with the post budget, see `lib/images.ts`,
   * where the numbers and reasons for each one live. This was missing here and
   * already existed in the chat: this box read the file as-is and refused at the
   * gate anything over three megabytes, which meant refusing any screenshot from
   * a large screen. A 4K screenshot comes in at about twelve megabytes and leaves
   * here at a few hundred kilobytes.
   *
   * **The remaining limit is what actually goes in the thread**, measured by
   * `bytesQueAindaCabem` like files are, not by a round number typed by hand,
   * which is what was here and stopped meaning anything the day images started
   * shrinking.
   *
   * **Sequential on purpose**, for the same reason as files: each image accepted
   * changes the budget for the next one.
   */
  const addImages = async (escolhidas: File[]): Promise<void> => {
    if (escolhidas.length === 0) return
    const espaço = IMAGENS_MAX_POST - images.length
    if (espaço <= 0) {
      setNote(strings.social.imagesFull(IMAGENS_MAX_POST))
      return
    }
    setNote(null)
    setReducao(null)
    setAvisoDoGif(null)
    setBusy(true)
    try {
      let gasto = ocupadoNaPublicacao
      const novas: string[] = []
      const originais: File[] = []
      const finais: { bytes: number }[] = []
      let gifParado: string | null = null
      for (const file of escolhidas.slice(0, espaço)) {
        // A GIF keeps its animated cap only while it still fits in the post.
        const orcamento = orcamentoDaImagem(file, gasto, IMAGE_BUDGETS.post)
        // Metadata always stripped; resized and re-encoded unless "Send originals" is on (Settings).
        const imagem = await prepararImagem(file, orcamento, { original: prefs.enviarOriginais })
        // The type comes from the data URL the compressor returned, not from the file:
        // an image recoded to WebP is no longer the PNG that came in.
        const mediaType = imagem.dataUrl.slice(5, imagem.dataUrl.indexOf(";")) || "image/*"
        if (imagem.bytes > bytesQueAindaCabem(gasto, mediaType)) {
          setNote(strings.social.imagesNoRoom)
          break
        }
        gasto += imagem.dataUrl.length
        novas.push(imagem.dataUrl)
        originais.push(file)
        finais.push(imagem)
        gifParado ??= avisoDeAnimacaoPerdida(file, imagem, orcamento, "mensagem")
      }
      if (novas.length > 0) {
        onDraft({ images: [...images, ...novas].slice(0, IMAGENS_MAX_POST) })
        setReducao(resumoDaReducao(originais, finais))
        setAvisoDoGif(gifParado)
      }
    } catch (erro) {
      // The phrase comes from the compressor as a stable key ("this device cannot
      // shrink images") and it's the translation that the code and language give it.
      // Swapping it for a generic one would erase the only useful clue.
      setNote(traduzirErro(erro))
    } finally {
      setBusy(false)
    }
  }

  /**
   * Swap the cover for the crop. The thread limit starts over without the old
   * cover: a small PNG that passed through unchanged could come out bigger after
   * cropping, and a post that doesn't fit gets refused entirely on the other side.
   */
  const trocarCapa = (imagem: CompressedImage): void => {
    setCapaAEnquadrar(null)
    const antiga = images[0]
    if (antiga === undefined) return
    const mediaType = imagem.dataUrl.slice(5, imagem.dataUrl.indexOf(";")) || "image/*"
    if (imagem.bytes > bytesQueAindaCabem(ocupadoNaPublicacao - antiga.length, mediaType)) {
      setNote(strings.social.imagesNoRoom)
      return
    }
    setReducao(null)
    onDraft({ images: [imagem.dataUrl, ...images.slice(1)] })
  }

  /**
   * Attach a video to the post. One only, and no transcoding: it goes as-is.
   *
   * Type and size are rejected before reading the file; duration and thumbnail
   * (the frame at 1 s) are read in an off-screen `<video>`. See `lib/videos.ts`.
   * Bytes are only read at publish time: a draft with a 25 MB video doesn't hold
   * 25 MB in memory twice.
   */
  /**
   * The video being compressed, and the file it came from (for "Send
   * original"). One at a time: a post takes one video.
   */
  const [compressao, setCompressao] = useState<ItemDaCompressao | null>(null)
  const trabalhoDoVideo = useRef<{ controlo: AbortController; ficheiro: File } | null>(null)
  const ultimoVideo = useRef<File | null>(null)

  /**
   * Attach a video to the post, compressed on this device first (before
   * encryption; `lib/compressao/`): H.264 up to 1080p and 30 fps with
   * WebCodecs, in a worker, with progress and Cancel. Where the device cannot
   * transcode, the original goes within the 25 MB limit, and the line says so.
   * "Send original" (per video, or by default from Settings) skips the
   * transcode. The thumbnail and duration are then read from what goes.
   */
  const addVideo = async (ficheiro: File | undefined, original = prefs.enviarOriginais, substituir = false): Promise<void> => {
    if (!ficheiro) return
    if (video && !substituir) {
      setNote(strings.social.videoOnlyOne)
      return
    }
    trabalhoDoVideo.current?.controlo.abort()
    const controlo = new AbortController()
    trabalhoDoVideo.current = { controlo, ficheiro }
    ultimoVideo.current = ficheiro
    const nome = nomeSeguro(ficheiro.name || "video")
    setNote(null)
    setBusy(true)
    setCompressao({ id: "video", nome, estado: "a-comprimir", progresso: 0 })
    try {
      const pronto = await prepararVideo(ficheiro, {
        sinal: controlo.signal,
        original,
        onProgresso: (fraccao) => setCompressao((actual) => (actual && actual.estado === "a-comprimir" ? { ...actual, progresso: fraccao } : actual)),
      })
      if (trabalhoDoVideo.current?.controlo !== controlo) return
      const lido = await lerVideo(pronto.blob)
      onDraft({
        video: {
          ficheiro: pronto.blob,
          name: ficheiro.name || "video",
          mediaType: pronto.mediaType,
          bytes: pronto.bytes,
          duration: lido.duration,
          poster: lido.poster,
        },
      })
      setCompressao(
        pronto.recoded
          ? { id: "video", nome, estado: "feito", antes: ficheiro.size, depois: pronto.bytes }
          : { id: "video", nome, estado: "original", ...(pronto.motivo ? { motivo: pronto.motivo } : {}) },
      )
    } catch (erro) {
      if (trabalhoDoVideo.current?.controlo !== controlo) return
      setCompressao(null)
      if (!controlo.signal.aborted) setNote(traduzirErro(erro))
    } finally {
      if (trabalhoDoVideo.current?.controlo === controlo) {
        trabalhoDoVideo.current = null
        setBusy(false)
      }
    }
  }

  const cancelarCompressao = (): void => {
    trabalhoDoVideo.current?.controlo.abort()
    trabalhoDoVideo.current = null
    setCompressao(null)
    setBusy(false)
  }

  /** "Send original": stop the transcode (or drop the compressed one) and attach the file as chosen. */
  const enviarVideoOriginal = (): void => {
    const ficheiro = trabalhoDoVideo.current?.ficheiro ?? ultimoVideo.current
    trabalhoDoVideo.current?.controlo.abort()
    trabalhoDoVideo.current = null
    if (!ficheiro) return
    onDraft({ video: undefined })
    void addVideo(ficheiro, true, true)
  }


  /**
   * Handle a `paste` in the post composer.
   *
   * The policy lives in `lib/colar.ts` and matches the chat: text wins, bytes
   * decide the type, either everything goes in or nothing does. Here it's just
   * the destination, the same `addImages` as the button, with the same
   * compressor and the same limits.
   */
  const colarFicheiros = (dados: DataTransfer): boolean =>
    colarImagens(dados, {
      aceitar: (imagens) => void addImages(imagens),
      recusar: () => setNote(strings.common.pasteNotImage),
    })

  const startEdit = (post: ChatMessage): void => {
    const id = post.payload.id
    if (!id) return
    const start = (): void => {
      const caption = post.payload.caption ?? ""
      const rich = richDoPayload(post.payload) ?? undefined
      // From one edit to another, the draft to put back is still the first one.
      const resume = editing?.resume ?? rascunhoAgora.current
      onDraft({ caption, rich, title: "", images: [], files: [], links: [], video: undefined, editing: { id, original: textoDaEdicao(caption, rich), resume } })
      captionRef.current?.focus()
    }
    if (!edicaoMudou) return start()
    void askDiscard().then((yes) => {
      if (yes) start()
    })
  }

  // Editing from Focus or Grid opens the composer first: focus it once it is drawn.
  useEffect(() => {
    if (editing) captionRef.current?.focus()
  }, [editing])

  const cancelEdit = (): void => {
    if (!editing) return
    onDraft(reporRascunho(editing.resume))
  }

  const deletePost = (post: ChatMessage): void => {
    const alvo = post.payload.id
    if (!alvo) return
    void confirmar({
      titulo: strings.social.deleteTitle,
      corpo: strings.social.deleteConfirm,
      verbo: strings.social.deleteAction,
      destructive: true,
    })
      .then(async (sim) => {
        if (!sim) return
        await bridge.social.remove(alvo)
        toast(strings.social.deleted)
      })
      .catch((error: Error) => toast(traduzirErro(error), "error"))
  }

  const publish = (): void => {
    // One at a time: the button says so, but Ctrl+Enter doesn't go through the button.
    if (aPublicar.current || busy || envioDoVideo || longoDemais) return
    // The caption every client reads, plus the formatting when there is any. See `leituraParaEnviar`.
    const leitura = leituraParaEnviar(docDoRascunho)
    const text = leitura.caption
    const tags = extractTags(textoSimples(docDoRascunho))
    if (!text && images.length === 0 && files.length === 0 && links.length === 0 && !video) return

    aPublicar.current = true
    setBusy(true)
    setNote(null)

    if (editing) {
      // An edit replaces the caption; the new #tags come from the new text on
      // every reader's device, same as they would on a fresh post.
      const { id, resume } = editing
      // The formatting only when there is some: a plain edit stays the call it always was.
      const editar = leitura.rich ? bridge.social.edit(id, text, leitura.rich) : bridge.social.edit(id, text)
      void editar
        .then(() => {
          setFolhaDeCompor(false)
          onDraft(reporRascunho(resume))
        })
        .catch((error: Error) => setNote(traduzirErro(error)))
        .finally(() => {
          aPublicar.current = false
          setBusy(false)
        })
      return
    }

    const extras = {
      media: [
          ...images.map((inline, index) => ({
            inline,
            name: `imagem-${index + 1}`,
            mediaType: inline.slice(5, inline.indexOf(";")) || "image/*",
          })),
          // In the SAME list as images, like in the chat: in the thread they're the same
          // thing, and it's the adapter's `kindOf` that separates them again. A new field
          // in the payload would force all already-installed clients to learn it just to
          // see an attachment their schema already knew how to draw.
          ...files.map((ficheiro) => ({
            inline: ficheiro.dataUrl,
            name: ficheiro.name,
            mediaType: ficheiro.mediaType,
          })),
        ],
        links,
        ...(draft.title?.trim() ? { title: draft.title.trim() } : {}),
        ...(leitura.rich ? { rich: leitura.rich } : {}),
      }

    /*
      With video: the post goes through the video bridge, which sends the parts
      next and only resolves when the last one is out. Progress comes via the
      `video` event, and "Cancel" deletes the post. Without video, the normal path.
    */
    const enviar = ((): Promise<unknown> => {
      if (!video || !bridge.video) return bridge.social.post(text, tags, extras)
      const ponte = bridge.video
      const largar = bridge.on.video?.((evento) => {
        if (evento.fase === "a-enviar") setEnvioDoVideo({ feitas: evento.feitas, de: evento.de })
      })
      return video.ficheiro
        .arrayBuffer()
        .then((buffer) =>
          ponte.publicar(text, tags, extras, {
            bytes: new Uint8Array(buffer),
            name: video.name,
            mediaType: video.mediaType,
            duration: video.duration,
            poster: video.poster,
          }),
        )
        .finally(() => {
          largar?.()
          setEnvioDoVideo(null)
        })
    })()

    // What was posted, just as it was at the click: only that gets cleared at the end.
    const publicado = draft
    void enviar
      .then(() => {
        onDraft(limparPublicado(publicado, rascunhoAgora.current))
        setFolhaDeCompor(false)
        // The compression note goes with the images it talked about.
        setReducao(null)
        setAvisoDoGif(null)
      })
      .catch((error: Error) => setNote(traduzirErro(error)))
      .finally(() => {
        aPublicar.current = false
        setBusy(false)
      })
  }

  // Closing or reloading mid-send cuts the video: the browser asks first.
  useEffect(() => {
    if (!envioDoVideo) return
    const avisar = (evento: BeforeUnloadEvent): void => {
      evento.preventDefault()
      evento.returnValue = ""
    }
    window.addEventListener("beforeunload", avisar)
    return () => window.removeEventListener("beforeunload", avisar)
  }, [envioDoVideo])

  /**
   * A video that does not fit in this device's vault (up to 4 million
   * characters per video, `VIDEO_NO_COFRE_MAX_CARACTERES`) stays only in the session memory. This is said
   * before posting: after the app closes, this device only sees it if it asks
   * the other members for it.
   */
  const videoSoNaSessao = video !== undefined && caracteresDeBase64(video.bytes) > VIDEO_NO_COFRE_MAX_CARACTERES

  /** Phone width draws the list until the phone layout (slice F) has its own view. */
  const vistaEfectiva: VistaDoFeed = telemovel ? "lista" : vista
  const temRascunho =
    caption.trim() !== "" || images.length > 0 || files.length > 0 || links.length > 0 || video !== undefined || (draft.title ?? "") !== ""
  /**
   * In Focus and Grid the composer is one line until it is used: it opens while
   * it has the focus or holds a draft (CSS `:focus-within`, no state to lose).
   */
  const compacto = vistaEfectiva !== "lista" && editing === null && !temRascunho && envioDoVideo === null

  /** The composer: at the top of the view on a computer, in a sheet on the phone. */
  const compositor = (
        <section className={compacto ? "card composer-card compacto" : "card composer-card"}>
          {editing && (
            <div className="editing-chip">
              <span>{strings.social.editingChip}</span>
              <Button variant="ghost" onClick={cancelEdit}>
                {strings.social.editCancel}
              </Button>
            </div>
          )}
          {/* The title (1.4.16, F20): the same field in every post composer. Without a title,
              no title shows anywhere. Editing only touches the caption: the field hides until
              the edit carries a title (1.4.17). */}
          {!editing && <CampoDoTitulo valor={draft.title ?? ""} onValor={(title) => onDraft({ title })} />}
          <EditorRico
            editorRef={captionRef}
            doc={docDoRascunho}
            onDoc={(doc) => onDraft({ rich: doc, caption: textoSimples(doc) })}
            rotulo={strings.social.placeholder}
            onKeyDown={(event) => {
              // The editor took its own shortcuts (Cmd+B and friends) before this.
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                publish()
              }
            }}
            onColarFicheiros={colarFicheiros}
          />

          {draftTags.length > 0 && (
            <ul className="tags tag-preview">
              <li className="tag-preview-label">{strings.social.tagPreview}</li>
              {draftTags.map((tag) => (
                <li key={tag} className="tag-pill">
                  #{tag}
                </li>
              ))}
            </ul>
          )}

          {images.length > 0 && (
            <div className="draft-images">
              {images.map((src, index) => (
                <div key={index} className="draft-image">
                  <img src={src} alt="" />
                  <button
                    onClick={() => {
                      onDraft({ images: images.filter((_, i) => i !== index) })
                      setAvisoDoGif(null)
                    }}
                    title={strings.common.remove}
                    aria-label={strings.common.remove}
                  >
                    ×
                  </button>
                  {index === 0 && podeEnquadrar() && (
                    <button
                      type="button"
                      className="draft-image-enquadrar"
                      onClick={() => setCapaAEnquadrar(dataUrlParaBlob(src))}
                      title={strings.enquadrar.enquadrarCapa}
                      aria-label={strings.enquadrar.enquadrarCapa}
                    >
                      <CropIcon />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {capaAEnquadrar && (
            <Enquadrar
              ficheiro={capaAEnquadrar}
              forma="capa"
              budget={IMAGE_BUDGETS.post}
              onGuardar={trocarCapa}
              onCancelar={() => setCapaAEnquadrar(null)}
            />
          )}

          {/* The files, in cards like the ones in the chat: what it is, what it's called,
              how much it weighs. No thumbnail, because a PDF doesn't have one. */}
          {files.length > 0 && (
            <ul className="composer-files">
              {files.map((file, index) => {
                const nome = nomeSeguro(file.name)
                return (
                  <li key={index}>
                    <span className="file-mark" aria-hidden="true">
                      {extensaoDe(nome) || "?"}
                    </span>
                    <span className="file-text">
                      <bdi className="file-name">{nome}</bdi>
                      <span className="file-meta">{formatarBytes(file.bytes)}</span>
                    </span>
                    <button
                      type="button"
                      title={strings.common.remove}
                      aria-label={strings.social.fileDrop(nome)}
                      onClick={() => onDraft({ files: files.filter((_, i) => i !== index) })}
                    >
                      ×
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {/* The video: the thumbnail with duration, name, and size. */}
          {video && (
            <div className="draft-video">
              <div className="draft-image">
                <img src={video.poster} alt="" />
                <span>{formatarDuracao(video.duration)}</span>
                {!envioDoVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      onDraft({ video: undefined })
                      setCompressao(null)
                    }}
                    title={strings.common.remove}
                    aria-label={strings.social.videoDrop(nomeSeguro(video.name))}
                  >
                    ×
                  </button>
                )}
              </div>
              <span className="file-text">
                <bdi className="file-name">{nomeSeguro(video.name)}</bdi>
                <span className="file-meta">{formatarBytes(video.bytes)}</span>
                {videoSoNaSessao && <span className="file-meta">{strings.social.videoOnlyThisSession}</span>}
              </span>
            </div>
          )}

          {/* Compressing the video on this device, before anything is encrypted or sent. */}
          {compressao && (
            <EstadoDaCompressao itens={[compressao]} onCancelar={cancelarCompressao} onEnviarOriginal={enviarVideoOriginal} />
          )}

          {/* Sending the video, part by part, with output. */}
          {envioDoVideo && (
            <div className="envio-do-video">
              <progress max={envioDoVideo.de} value={envioDoVideo.feitas} aria-hidden="true" />
              <span role="status">{strings.social.videoSending(envioDoVideo.feitas, envioDoVideo.de)}</span>
              <Button variant="ghost" onClick={() => void bridge.video?.cancelar()}>
                {strings.social.videoSendCancel}
              </Button>
            </div>
          )}

          {links.map((link, index) => (
            <LinkDraft
              key={index}
              link={link}
              onChange={(next) => onDraft({ links: links.map((item, i) => (i === index ? next : item)) })}
              onRemove={() => {
                if (cartaoDaLegenda.current !== null && mesmoEndereco(link, cartaoDaLegenda.current)) {
                  cartaoDaLegenda.current = null
                  setSemCartao(enderecoDaLegenda)
                }
                onDraft({ links: links.filter((_, i) => i !== index) })
              }}
            />
          ))}

          {/* No `warn`: shrinking a photo is not a problem. */}
          {reducao && <p className="field-note">{reducao}</p>}
          {avisoDoGif && (
            <p className="field-note" role="status">
              {avisoDoGif}
            </p>
          )}
          {note && (
            <p className="field-note warn">
              <TextoDeErro texto={note} />
            </p>
          )}

          <div className="composer-actions">
            {/* v1 edits touch the caption only, so media controls step aside. */}
            {!editing && (
              <>
                <label className="ghost file icon-only" data-tip={strings.social.attachImage} aria-label={strings.social.attachImage}>
                  <ImageIcon size={17} />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(event) => {
                      void addImages([...(event.target.files ?? [])])
                      event.target.value = ""
                    }}
                  />
                </label>
                {/* The clip, next to the photo, like in the chat, the same gesture has to
                    look the same in both places. No `accept`: any file works, and
                    size decides. The label states the limit before any choice. */}
                <label
                  className="ghost file icon-only"
                  data-tip={`${strings.social.fileAdd} ${strings.common.maximo(formatarBytes(FICHEIRO_MAX_BYTES))}`}
                  aria-label={strings.social.fileAdd}
                >
                  <PaperclipIcon size={17} />
                  <input
                    type="file"
                    multiple
                    onChange={(event) => {
                      void addFiles([...(event.target.files ?? [])])
                      event.target.value = ""
                    }}
                  />
                </label>
                {/* The video: only when the bridge knows it can send it. "Record video" opens
                    the back camera on a phone, and only shows on a touch screen. */}
                {bridge.video && (
                  <>
                    <label className="ghost file icon-only" data-tip={strings.social.attachVideo} aria-label={strings.social.attachVideo}>
                      <VideoIcon size={17} />
                      <input
                        type="file"
                        accept={ACEITA_VIDEO}
                        onChange={(event) => {
                          void addVideo(event.target.files?.[0])
                          event.target.value = ""
                        }}
                      />
                    </label>
                    <label className="ghost file so-toque" aria-label={strings.social.recordVideo}>
                      {strings.social.recordVideo}
                      <input
                        type="file"
                        accept="video/*"
                        capture="environment"
                        onChange={(event) => {
                          void addVideo(event.target.files?.[0])
                          event.target.value = ""
                        }}
                      />
                    </label>
                  </>
                )}
                <button
                  type="button"
                  className="ghost icon-only"
                  data-tip={strings.social.addLink}
                  aria-label={strings.social.addLink}
                  disabled={links.length >= 4}
                  onClick={() => onDraft({ links: [...links, { url: "", kind: "link" }] })}
                >
                  <LinkIcon size={16} />
                </button>
              </>
            )}
            <span className="hint">{strings.social.ctrlEnter}</span>
            <Button
              variant="primary"
              disabled={busy || longoDemais || (!caption.trim() && images.length === 0 && files.length === 0 && links.length === 0 && !video)}
              onClick={publish}
            >
              {busy ? strings.social.publishing : editing ? strings.social.save : strings.social.publish}
            </Button>
          </div>
        </section>
  )

  return (
    <main className="main">
      <ConnectionBanner state={connection} detail={connectionDetail} />
      <header className="topbar feed-topo">
        <h1>{strings.social.title}</h1>
        {!telemovel && <SeletorDeVista vista={vista} onVista={escolherVista} />}
        {compacto && (
          <Button variant="primary" className="feed-nova" onClick={() => captionRef.current?.focus()}>
            {strings.feed.novaPublicacao}
          </Button>
        )}
      </header>

      <div className={`feed vista-${vistaEfectiva}`}>
        {!telemovel && compositor}

        {activeTag && (
          <div className="feed-filter">
            <button
              type="button"
              className="filter-chip"
              title={strings.social.filterClear}
              aria-label={strings.social.filterChip(activeTag)}
              onClick={() => setActiveTag(null)}
            >
              #{activeTag}
              <span aria-hidden="true">×</span>
            </button>
          </div>
        )}

        {shown.length === 0 &&
          (activeTag ? (
            <EmptyState title={strings.social.emptyTagTitle(activeTag)} body={strings.social.emptyTagBody} />
          ) : circleSize > 0 ? (
            // Holding people's feeds and still reading nothing is not the same
            // silence as having nobody to read. Everything published before
            // this device had a seat in the group stays sealed — that is
            // forward secrecy working, not the app failing — and the only cure
            // is somebody publishing again. Saying so beats a blank page that
            // reads as "broken".
            <EmptyState title={strings.social.emptyCircleTitle} body={strings.social.emptyCircleBody(circleSize)} />
          ) : (
            <EmptyState title={strings.social.emptyTitle} body={strings.social.emptyBody} />
          ))}

        {vistaEfectiva === "foco" ? (
          <FeedFoco fonte={fonte} accoes={accoes} selecionada={selecionada} onSelecionar={selecionar} />
        ) : vistaEfectiva === "grelha" ? (
          <>
            <FaixaDeAmigos fonte={fonte} onAbrir={abrirEmFoco} />
            <FeedGrelha fonte={fonte} accoes={accoes} onAbrir={abrirEmFoco} />
          </>
        ) : telemovel ? (
          <>
            <FaixaDeAmigos fonte={fonte} onAbrir={irParaOCartao} onPublicar={() => setFolhaDeCompor(true)} />
            <FeedTelemovel fonte={fonte} accoes={accoes} />
          </>
        ) : (
          <FeedLista fonte={fonte} accoes={accoes} />
        )}
      </div>

      <LinhaDoEstado connection={connection} />

      {/* The phone: the composer is a sheet, opened from "Your post", "New post" anywhere, or Edit. */}
      {telemovel && (folhaDeCompor || editing !== null) && (
        <Modal
          className="sheet folha-de-compor"
          labelledBy="folha-de-compor-titulo"
          onClose={() => {
            if (editing) cancelEdit()
            setFolhaDeCompor(false)
          }}
          /* A draft stays for the next time; the text of an edit does not. */
          confirmDiscard={() => !edicaoMudou || askDiscard()}
        >
          <h2 id="folha-de-compor-titulo" className="visually-hidden">
            {strings.feed.novaPublicacao}
          </h2>
          {compositor}
        </Modal>
      )}

      {postMenu && (
        <ContextMenu
          at={postMenu.at}
          onClose={() => setPostMenu(null)}
          /* One menu for the profile, the feed and a feed room (1.4.16, F16): Copy link, Copy text ‖ Edit · Delete. */
          items={itensDoMenuDaPublicacao(postMenu.post, {
            ligacao:
              me !== null && postMenu.post.payload.id
                ? ligacaoDaPublicacao(serverOf(me), me, { autor: postMenu.post.sender, id: postMenu.post.payload.id })
                : null,
            copiar: copiarTexto,
            avisar: toast,
            ...(postMenu.post.sender === me
              ? { onEditar: () => startEdit(postMenu.post), onApagar: () => deletePost(postMenu.post) }
              : {}),
          })}
        />
      )}

      {/* Same sheet that the conversation uses. See `Lightbox`: it was written here
          inside, and the conversation lost it because of that. */}
      {zoom && <Lightbox item={zoom} onClose={() => setZoom(null)} />}
    </main>
  )
}
