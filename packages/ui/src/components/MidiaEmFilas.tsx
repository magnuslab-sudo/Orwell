import { useMemo } from "react"
import type { MediaItem } from "../types.js"
import { strings } from "../strings.js"
import { caixaDoItem, disporFilas } from "../lib/filasJustificadas.js"
import { dimensoesDaImagem } from "../lib/dimensoesDaImagem.js"
import { useLargura } from "../hooks/useLargura.js"
import { ImagemAPedido } from "./AnexoAPedido.js"
import { MediaLazy } from "./MediaLazy.js"
import { eVideo, VideoDaPublicacao } from "./VideoDaPublicacao.js"
import { PrevisaoDeVideo } from "./PrevisaoDeVideo.js"

/** A single item takes the full width; a taller one than 4:5 is letterboxed in a 4:5 box. */
export const RACIO_UNICO_MIN = 4 / 5

/** Width over height of a media item, from what is on the device; NaN when unknown. */
export function racioDoItem(item: MediaItem): number {
  if (item.w && item.h) return item.w / item.h
  const d = dimensoesDaImagem(item.inline ?? item.poster)
  return d ? d.largura / d.altura : Number.NaN
}

/** One media item drawn whole in its box: the same parts `PostImages` uses, contained. */
export function MidiaInteira({
  item,
  onOpen,
  previsao,
}: {
  item: MediaItem
  onOpen?: ((item: MediaItem) => void) | undefined
  /** A video here may play a muted preview (Grid tiles and phone cards). */
  previsao?: { ligada: boolean; movimentoReduzido: boolean } | undefined
}): React.JSX.Element {
  if (eVideo(item))
    return previsao ? (
      <>
        <VideoDaPublicacao item={item} />
        <PrevisaoDeVideo item={item} ligada={previsao.ligada} movimentoReduzido={previsao.movimentoReduzido} />
      </>
    ) : (
      <VideoDaPublicacao item={item} />
    )
  if (item.evicted) return <ImagemAPedido item={item} onOpen={onOpen} />
  if (item.ref) return <MediaLazy item={item} onOpen={onOpen} />
  const imagem = <img src={item.inline ?? item.url} alt={item.name ?? ""} loading="lazy" decoding="async" />
  if (!onOpen) return imagem
  return (
    <button type="button" className="image-open" title={strings.social.viewImage} onClick={() => onOpen(item)}>
      {imagem}
    </button>
  )
}

/**
 * A post's media in justified rows (never cropped, 08/12/2026).
 *
 * Each item keeps its own ratio; a row is scaled so its items fill the width.
 * A very tall or very wide item gets a bounded box and is letterboxed on a
 * neutral surface (`lib/filasJustificadas.ts`). Full rows are drawn with
 * `flex: <ratio> 1 0` and `aspect-ratio`, so the browser does the exact
 * widths; the last row keeps the target height.
 */
export function MidiaEmFilas({
  media,
  onOpen,
  alvo = 280,
  intervalo = 8,
  previsao,
}: {
  media: MediaItem[]
  onOpen?: ((item: MediaItem) => void) | undefined
  previsao?: { ligada: boolean; movimentoReduzido: boolean } | undefined
  /** Target row height in pixels. */
  alvo?: number
  intervalo?: number
}): React.JSX.Element | null {
  const [ref, largura] = useLargura(600)
  const filas = useMemo(
    () => disporFilas(media.map((item, i) => ({ id: String(i), racio: racioDoItem(item) })), largura, alvo, intervalo),
    [media, largura, alvo, intervalo],
  )
  if (media.length === 0) return null
  if (media.length === 1) {
    // One item: the full width, its own ratio, a tall one capped at 4:5 and letterboxed.
    const unico = media[0] as MediaItem
    const caixa = Math.max(caixaDoItem(racioDoItem(unico)), RACIO_UNICO_MIN)
    return (
      <div ref={ref} className="filas-de-midia">
        <div className="fila">
          <div className="fila-item unico" style={{ aspectRatio: String(caixa), flex: "1 1 auto" }}>
            <MidiaInteira item={unico} onOpen={onOpen} previsao={previsao} />
          </div>
        </div>
      </div>
    )
  }
  return (
    <div ref={ref} className="filas-de-midia" style={{ gap: intervalo }}>
      {filas.map((fila, f) => (
        <div key={f} className="fila" style={{ gap: intervalo }}>
          {fila.itens.map((disposto) => {
            const item = media[Number(disposto.id)] as MediaItem
            const caixa = caixaDoItem(disposto.racio)
            return (
              <div
                key={disposto.id}
                className="fila-item"
                style={
                  fila.incompleta
                    ? { aspectRatio: String(caixa), flex: "none", width: `${(disposto.largura / largura) * 100}%` }
                    : { aspectRatio: String(caixa), flex: `${caixa} 1 0` }
                }
              >
                <MidiaInteira item={item} onOpen={onOpen} previsao={previsao} />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
