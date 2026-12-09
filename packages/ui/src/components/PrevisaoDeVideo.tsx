import { createContext, useContext, useEffect, useRef, useState } from "react"
import { BridgeContext } from "../App.js"
import { strings } from "../strings.js"
import type { MediaItem } from "../types.js"
import { usePaginaVisivel } from "../hooks/usePaginaVisivel.js"

/** On screen at least this much, for `ESPERA_MS`, and the preview starts. */
export const LIMIAR_ENTRA = 0.6
/** Under this much on screen, it stops. */
export const LIMIAR_SAI = 0.3
export const ESPERA_MS = 500

/** Sent by any player that starts with sound (`VideoDaPublicacao`): a preview gives way. */
export const EVENTO_VIDEO_A_TOCAR = "orwell:video-a-tocar"

/**
 * This device is in a call. The shell provides it (`App.tsx`); no preview
 * starts while it is true, and one that plays stops: a call needs the
 * bandwidth, the decoder and the attention (feed plan, open item of slice H).
 */
export const EmChamadaContext = createContext(false)

/** One preview alive at a time across the feed: starting one stops the other. */
let actual: { parar: () => void } | null = null

/** Does this device ask to save data? */
function poupaDados(): boolean {
  const ligacao = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return ligacao?.saveData === true
}

/**
 * The muted video preview of a Grid tile or a phone card (decision 1:
 * on by default, a switch in Settings turns it off).
 *
 * Privacy first (plan section 5): it plays ONLY bytes already on this device.
 * Looking at a post never asks anyone for bytes and never sends anything: a
 * preview that fetched on visibility would tell others "this person is looking
 * at this post now". So: `bridge.video.estado` must say "pronto" (local), then
 * `bridge.video.bytes` reads the local store.
 *
 * Starts at 60 % on screen for 500 ms; stops under 30 %, when the page is
 * hidden, when another video starts, during a call, or on Pause. Always muted. Under reduced
 * motion it never starts by itself (decision 2): the tap on the poster plays,
 * as always.
 */
export function PrevisaoDeVideo({
  item,
  ligada,
  movimentoReduzido,
}: {
  item: MediaItem
  /** The Settings switch. */
  ligada: boolean
  movimentoReduzido: boolean
}): React.JSX.Element | null {
  const bridge = useContext(BridgeContext)
  const raiz = useRef<HTMLDivElement | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const urlRef = useRef<string | null>(null)
  const [parada, setParada] = useState(false)
  const visivel = usePaginaVisivel()
  const emChamada = useContext(EmChamadaContext)
  const sha = item.partes?.sha256 ?? ""
  const permitida = ligada && !movimentoReduzido && !emChamada && !parada && visivel && Boolean(sha) && Boolean(bridge?.video)

  useEffect(() => {
    const no = raiz.current
    if (!permitida || !no || typeof IntersectionObserver === "undefined" || poupaDados()) return
    let temporizador: ReturnType<typeof setTimeout> | null = null
    let vivo = true
    const largar = (): void => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
      setUrl(null)
    }
    const eu = { parar: largar }
    const comecar = async (): Promise<void> => {
      const video = bridge?.video
      if (!vivo || !video) return
      const situacao = await video.estado(sha).catch(() => null)
      if (!vivo || situacao?.fase !== "pronto") return
      const bytes = await video.bytes(sha).catch(() => null)
      if (!vivo || !bytes) return
      if (actual && actual !== eu) actual.parar()
      actual = eu
      urlRef.current = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: item.mediaType ?? "video/mp4" }))
      setUrl(urlRef.current)
    }
    const vigia = new IntersectionObserver(
      (entradas) => {
        if (!vivo) return
        const racio = entradas[0]?.intersectionRatio ?? 0
        if (racio >= LIMIAR_ENTRA) {
          if (!temporizador && !urlRef.current) temporizador = setTimeout(() => void comecar(), ESPERA_MS)
        } else {
          if (temporizador) clearTimeout(temporizador)
          temporizador = null
          if (racio < LIMIAR_SAI) largar()
        }
      },
      { threshold: [0, LIMIAR_SAI, LIMIAR_ENTRA, 1] },
    )
    vigia.observe(no)
    const outroComecou = (): void => largar()
    window.addEventListener(EVENTO_VIDEO_A_TOCAR, outroComecou)
    return () => {
      vivo = false
      if (temporizador) clearTimeout(temporizador)
      vigia.disconnect()
      window.removeEventListener(EVENTO_VIDEO_A_TOCAR, outroComecou)
      if (actual === eu) actual = null
      largar()
    }
  }, [permitida, bridge, sha, item.mediaType])

  return (
    <div ref={raiz} className="previsao-de-video" data-a-tocar={url ? "" : undefined}>
      {url && (
        <>
          <video src={url} muted autoPlay loop playsInline aria-hidden="true" tabIndex={-1} />
          <span className="previsao-rotulo">{strings.feed.previsaoSemSom}</span>
          <button
            type="button"
            className="previsao-parar"
            aria-label={strings.feed.pararPrevisao}
            title={strings.feed.pararPrevisao}
            onClick={(evento) => {
              evento.stopPropagation()
              setParada(true)
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
            </svg>
          </button>
        </>
      )}
    </div>
  )
}
