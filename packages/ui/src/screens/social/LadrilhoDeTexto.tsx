import { useMemo } from "react"
import { RichText } from "../../components/RichText.js"
import { strings } from "../../strings.js"
import type { ChatMessage } from "../../types.js"
import { formaDoTexto } from "./formaDoTexto.js"
import { TextoRico } from "./TextoRico.js"

/**
 * A text post as a tile among media (approved profile mockup, 12/2026, board
 * "Text posts"). The shape comes from `formaDoTexto`: a short quote, a plain
 * square, a note with its heading, or the start of a long text with "Read
 * more". The ground is a tint of one of the 12 colours (`chao-<name>` in
 * `vistasDoFeed.css`, per theme); the formatting is the post's own rich text.
 *
 * The box is the caller's: it sets `aspect-ratio` from `formaDoTexto(...).racio`
 * so the row layout and the drawing agree. Sizes follow the tile's width
 * (container query units), so one tile reads the same in a 300 px desktop row
 * and a 170 px phone row. Links are drawn as text here: a tile opens the post,
 * and the post is where a link is followed.
 */
export function LadrilhoDeTexto({
  post,
  meta,
  escondido = false,
}: {
  post: ChatMessage
  /** "Ana · 6 h ago": the line at the foot, when the host has room for it. */
  meta?: string | undefined
  /** The host names the tile on its own button: the words are not read twice. */
  escondido?: boolean | undefined
}): React.JSX.Element {
  const forma = useMemo(() => formaDoTexto(post.payload, post.sender), [post.payload, post.sender])
  const corpo = forma.corpo ? (
    <TextoRico doc={forma.corpo} semLigacoes />
  ) : (
    <RichText semLigacoes>{forma.texto}</RichText>
  )
  return (
    // The outer box is the size container: the tile's own padding and type follow its width.
    <div className="texto-ladrilho-caixa">
    <div
      className={`texto-ladrilho forma-${forma.forma} chao-${forma.cor}`}
      data-forma={forma.forma}
      {...(escondido ? { "aria-hidden": true } : {})}
    >
      {forma.forma === "curta" && (
        <span className="tl-aspas" aria-hidden="true">
          “
        </span>
      )}
      {forma.forma === "nota" && <p className="tl-rotulo">{strings.feed.notaRotulo}</p>}
      {forma.titulo && (forma.forma === "nota" || forma.forma === "longa") && <p className="tl-titulo">{forma.titulo}</p>}
      <div className="tl-corpo">{corpo}</div>
      {forma.forma === "longa" ? (
        <>
          <span className="tl-desvanecer" aria-hidden="true" />
          <span className="tl-ler-mais">{strings.feed.lerMais(forma.minutos)}</span>
        </>
      ) : (
        meta && <p className="tl-meta">{meta}</p>
      )}
    </div>
    </div>
  )
}
