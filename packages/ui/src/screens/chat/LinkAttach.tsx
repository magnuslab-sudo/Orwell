import { useEffect, useRef, useState } from "react"
import { youtubeIdOf } from "@enclave/protocol"
import { useBridge } from "../../App.js"
import type { LinkCard } from "../../bridge.js"
import { compressImage, IMAGE_BUDGETS } from "../../lib/images.js"
import { domainOf } from "../../lib/format.js"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { strings, traduzirErro } from "../../strings.js"
import { fetchPreviewViaHost, type PreviewFields } from "../social/fetchPreview.js"
import { LinkPreview } from "../social/LinkPreview.js"
import { VideoPreviews } from "./videoPreviews.js"

/** How long to wait after the last key before fetching on its own. The same as
 * the feed draft uses, for the same reason: an address being typed passes
 * through many states before it is complete. */
const AUTO_DELAY_MS = 700

/**
 * Compose a link preview in the input box.
 *
 * **The rule, which is the whole product:** whoever SENDS fetches the preview
 * once, and it travels inside the encrypted message. Whoever reads never talks
 * to the site. Otherwise, the link's server would know the IP address of each
 * person who opened the conversation, the time they opened it, without anyone
 * having pressed anything, a read receipt delivered to a third party who was
 * never part of the conversation. It is the same reasoning, and the same code,
 * that the feed already uses; see `fetchPreview.ts`.
 *
 * **Every link enters on its own (1.4.16).** A card on every shared link, in the
 * feed and in the chat. Until 1.4.15 only a YouTube
 * video was fetched on its own and any other site waited for a tap; now any
 * address in the box is fetched 700 ms after the last key, once per address,
 * by the same path (the host's `linkPreview`, behind its SSRF guard). The tap
 * is no longer needed; the "x" still takes the card off before sending.
 *
 * **What is not free, and is written in `docs/THREAT-MODEL.md`:** writing a
 * link in the box is now enough for the host to fetch that page, even if the
 * message is never sent. On the desktop app the host is this machine and no
 * one else finds out; on the web it is the homeserver, and what comes out of it
 * is a request from a server, not from a person. A YouTube address still only
 * carries an identifier to a fixed destination (`preverYoutube` on the host).
 *
 * **The card is born with the address, before any request.** Without the card
 * there are no `links` in the message, and without `links` the reader gets text
 * and nothing else, someone who pastes a link and presses Enter the next
 * instant would miss it. The cold card is the facade to fill: for a video it is
 * already playable, for any other site it shows the domain and the address.
 * The title and thumbnail arrive next and are trim. That is why a failed fetch
 * breaks nothing here: the card never comes out empty.
 *
 * **Who fetches, and why it changed.** There used to be a fetch done by the
 * browser itself, and it could NEVER work: the app's content policy has
 * `connect-src 'self'`, so the request dies in the browser before the site has
 * a chance to allow it. The symptom was a card without a thumbnail, always, and
 * an error in the console that no one read. The feed already moved past that
 * path; the conversation was left behind. Now it asks the host,  * `fetchPreviewViaHost`, the same entry the feed uses, and which the entry
 * itself says was written for this.
 *
 * Who the host is decides what is paid: on Electron it is the main process of
 * this machine and no one finds out anything; on the web it is the homeserver,
 * which now sees which links are shared. **What never changes either way is the
 * promise to whoever reads:** the pixels travel inside the encrypted message,
 * and whoever opens the conversation does not talk to the site, Google, or the
 * host.
 *
 * **Why there is a manual path.** There are sites that will not let themselves
 * be read any way. A card that came back with no title and no picture keeps the
 * button: a second try by hand, and if that fails too, the title is written and
 * the thumbnail is chosen from the disk. The promise to whoever reads stays the
 * same, because the bytes still come out from inside here.
 */
/**
 * What the sites of this session answered (1.4.17). In memory only, never on
 * disk, and bounded: the oldest go first. By video identifier or by address,
 * like the references they replace. An empty answer is an answer too: it is
 * kept, and the card shows the button for a second try.
 *
 * A request that FAILED is not kept (C-3, 1.4.20): the network came back, or
 * the server's limit passed, and the next card of the address asks again. One
 * failure used to leave the address with no title until a reload.
 */
const CARTOES_NA_SESSAO_MAX = 200
const GUARDADOS_NA_SESSAO = new Map<string, PreviewFields>()
/** The requests on their way: a card that mounts meanwhile waits for the same one. */
const EM_VOO = new Map<string, Promise<PreviewFields>>()

/** Ask once: the request of this address already on its way, or a new one. */
function pedirCartao(chave: string, pedir: () => Promise<PreviewFields>): Promise<PreviewFields> {
  const emVoo = EM_VOO.get(chave)
  if (emVoo) return emVoo
  const pedido = pedir()
  EM_VOO.set(chave, pedido)
  // Forgotten meanwhile (`esquecerCartoesDaSessao`): the answer is of another account, and is not kept.
  const chegou = (campos: PreviewFields | null): void => {
    if (EM_VOO.get(chave) !== pedido) return
    EM_VOO.delete(chave)
    if (campos === null) return
    GUARDADOS_NA_SESSAO.delete(chave)
    GUARDADOS_NA_SESSAO.set(chave, campos)
    while (GUARDADOS_NA_SESSAO.size > CARTOES_NA_SESSAO_MAX) {
      const primeira = GUARDADOS_NA_SESSAO.keys().next().value
      if (primeira === undefined) break
      GUARDADOS_NA_SESSAO.delete(primeira)
    }
  }
  pedido.then(chegou, () => chegou(null))
  return pedido
}

/** How many addresses this session remembers. For the tests of the forgetting. */
export function cartoesNaSessao(): number {
  return GUARDADOS_NA_SESSAO.size + EM_VOO.size
}

/** Forget every card of the session: the account locked or changed, and the tests between cases. */
export function esquecerCartoesDaSessao(): void {
  GUARDADOS_NA_SESSAO.clear()
  EM_VOO.clear()
}

export function LinkAttach({
  url,
  card,
  onChange,
  onDismiss,
  previews,
}: {
  /** The address found in the text being typed. */
  url: string
  /** The composed card, if it exists. */
  card: LinkCard | null
  onChange: (card: LinkCard | null) => void
  /** Dismiss the preview for this address. The link still goes. */
  onDismiss: () => void
  /** The compose box's video previews, shared with Enter (see `VideoPreviews`). Without it, the card keeps its own. */
  previews?: VideoPreviews
}): React.JSX.Element {
  const bridge = useBridge()
  const proprias = useRef<VideoPreviews | null>(null)
  const videoPreviews = previews ?? (proprias.current ??= new VideoPreviews((alvo) => bridge.social.linkPreview(alvo)))
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  /** True after a failed attempt: only then do the manual fields appear. */
  const [manual, setManual] = useState(false)
  /** The automatic fetch of this address ended with nothing: the button offers a second try. */
  const [semNada, setSemNada] = useState(false)

  /** The video identifier, or null. From the ADDRESS, never from `kind`. */
  const videoId = youtubeIdOf(url)

  /**
   * What came from the addresses already asked for (`GUARDADOS_NA_SESSAO`).
   *
   * A video is saved by identifier, not address, because `?t=42` written next is
   * the same video: without this, each key after the identifier was another
   * request, and the card that had already arrived would vanish with it, the
   * composer throws away the card whenever the address changes, on purpose.
   * Any other link is saved by its address.
   *
   * Since 1.4.17 these live for the session, not for this component. The
   * component unmounts each time the address leaves the box, so the same
   * address was asked for again in every message and in every room: the
   * homeserver (web) or the site (installed app) heard of it each time.
   */
  /*
    The request in flight belongs to one address and to this mounted card. An
    answer that comes after the card was closed with "x", or after the address
    changed, is dropped (1.4.17): it used to put the card back in the box's
    state, and the message left with a title and a picture nobody saw.
  */
  const urlActual = useRef(url)
  urlActual.current = url
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  // New address, new card: the previous one doesn't describe this one.
  useEffect(() => {
    setNote(null)
    setManual(false)
    setSemNada(false)
  }, [url])

  /** The address whose request failed in THIS card: more letters after it do not ask again, the button does. */
  const falhou = useRef<string | null>(null)
  /** What the memory of the session knows this address by. */
  const chave = videoId ?? url

  const buscar = (automatico: boolean): void => {
    setBusy(true)
    setNote(null)
    const base: LinkCard = { url, kind: videoId ? "video" : "link" }
    const aindaEEste = (): boolean => montado.current && urlActual.current === url
    // A video goes through the box's shared previews, so Enter waits on this same request.
    // What comes is kept for the session even when nobody is looking: the next card of this address needs no request.
    void pedirCartao(chave, () =>
      (videoPreviews.of(url) ?? fetchPreviewViaHost(url, (alvo) => bridge.social.linkPreview(alvo))).then((preview) => ({
        ...(preview.title ? { title: preview.title } : {}),
        ...(preview.description ? { description: preview.description } : {}),
        ...(preview.siteName ? { siteName: preview.siteName } : {}),
        ...(preview.thumbnail ? { thumbnail: preview.thumbnail } : {}),
      })),
    )
      .then((campos) => {
        if (!aindaEEste()) return
        if (Object.keys(campos).length === 0) {
          // An automatic search that finds nothing doesn't interrupt the writer: the
          // alert goes to whoever requested it. See the `catch` for the same reason.
          if (!automatico) {
            setNote(strings.linkCard.fetchEmpty)
            setManual(true)
          } else setSemNada(true)
          onChange(base)
          return
        }
        onChange({ ...base, ...campos })
      })
      .catch(() => {
        if (montado.current) falhou.current = chave
        if (!aindaEEste()) return
        // A site that won't load even here, or a host that doesn't recognize the
        // request. There's nothing to fix on this end. What we have is the path at
        // hand, which always works and gives the same result to anyone reading it, // and in a video it's not even needed, because the preview is already reproducible.
        if (!automatico) {
          setNote(strings.linkCard.fetchFailed)
          setManual(true)
        } else setSemNada(true)
        onChange(base)
      })
      .finally(() => {
        if (montado.current) setBusy(false)
      })
  }

  /**
   * Every link loads on its own: first the cold card, then the preview.
   *
   * The `card.url === url` guard is not excessive. When the address changes,
   * child effects run before the parent's, so the card we see here is still
   * from the previous address, and without this comparison the guard would
   * give up seeing a title that no longer describes anything, leaving the
   * compositor to discard the card right after.
   */
  useEffect(() => {
    // A card with content, at this address, is the writer's choice: we don't override it.
    if (card && card.url === url && (card.title !== undefined || card.thumbnail !== undefined)) return

    const guardado = GUARDADOS_NA_SESSAO.get(chave)
    onChange({ url, kind: videoId ? "video" : "link", ...(guardado ?? {}) })
    if (guardado) {
      if (Object.keys(guardado).length === 0) setSemNada(true)
      return
    }
    if (EM_VOO.has(chave)) {
      buscar(true)
      return
    }
    if (falhou.current === chave) {
      setSemNada(true)
      return
    }

    const relogio = setTimeout(() => buscar(true), AUTO_DELAY_MS)
    return () => clearTimeout(relogio)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, url])

  const escolherMiniatura = (file: File | undefined): void => {
    if (!file) return
    setNote(null)
    // Through the common compressor, like all other images: the thumbnail travels
    // inside the message and uses the same budget as everything else.
    void compressImage(file, IMAGE_BUDGETS.thumbnail)
      .then((imagem) => onChange({ ...(card ?? { url, kind: "link" }), thumbnail: imagem.dataUrl }))
      .catch((erro: Error) => setNote(traduzirErro(erro)))
  }

  /**
   * The card is drawn from the moment it is born: the cold card is exactly what
   * the reader gets if the search finds nothing (the domain and the address, or
   * the playable facade of a video). The button stays only on a link card with
   * nothing found, as a second try; a video never needs it.
   */
  const temCartao = card !== null && card.url === url
  const temConteudo = card !== null && (card.title !== undefined || card.thumbnail !== undefined)

  return (
    <div className="link-attach">
      <div className="link-attach-row">
        <span className="link-attach-domain" title={url}>
          {domainOf(url)}
        </span>
        {!videoId && !temConteudo && !manual && semNada && (
          <button type="button" className="link-attach-action" disabled={busy} onClick={() => buscar(false)}>
            {busy ? strings.linkCard.fetching : strings.chat.linkPreviewAsk}
          </button>
        )}
        <button
          type="button"
          className="link-attach-close"
          title={strings.chat.linkPreviewDrop}
          aria-label={strings.chat.linkPreviewDrop}
          onClick={onDismiss}
        >
          ×
        </button>
      </div>

      {/* Exactly the card the reader will see, no approximations. */}
      {temCartao && card && <LinkPreview link={card} />}

      {manual && (
        <div className="link-attach-manual">
          <input
            value={card?.title ?? ""}
            placeholder={strings.linkCard.titlePlaceholder}
            maxLength={200}
            onChange={(event) => onChange({ ...(card ?? { url, kind: "link" }), title: event.target.value })}
          />
          <label className="ghost file">
            {strings.linkCard.pickThumb}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => {
                escolherMiniatura(event.target.files?.[0])
                event.target.value = ""
              }}
            />
          </label>
        </div>
      )}

      {note && (
        <p className="field-note warn">
          <TextoDeErro texto={note} />
        </p>
      )}
    </div>
  )
}
