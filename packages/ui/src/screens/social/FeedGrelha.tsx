import { useMemo, useState } from "react"
import { useLargura } from "../../hooks/useLargura.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { useMovimentoReduzido } from "../../hooks/useMovimentoReduzido.js"
import { caixaDoItem, disporFilas } from "../../lib/filasJustificadas.js"
import { strings } from "../../strings.js"
import type { ChatMessage, MediaItem } from "../../types.js"
import { MidiaInteira, racioDoItem } from "../../components/MidiaEmFilas.js"
import { NO_ENGAGEMENT } from "./engagement.js"
import { CabecalhoDaPublicacao } from "./CartaoDaPublicacao.js"
import { chaveDaPublicacao, type AccoesDoFeed, type FonteDoFeed } from "./fonteDoFeed.js"
import { ResumoDeReaccoes } from "./ResumoDeReaccoes.js"
import { imagensDaPublicacao, inicioDaPublicacao, tipoDaPublicacao, videoDaPublicacao } from "./tipoDaPublicacao.js"
import { formaDoTexto } from "./formaDoTexto.js"
import { LadrilhoDeTexto } from "./LadrilhoDeTexto.js"
import { JANELA_DO_FEED } from "./FeedLista.js"

/**
 * The box a link or poll tile takes: not a picture, so no crop question. A
 * text post takes the box of its shape (`formaDoTexto`: square or 4:5).
 */
const RACIO_SEM_MIDIA: Record<"ligacao" | "votacao", number> = {
  ligacao: 1.3,
  votacao: 1.1,
}

/** The first media item of a post and its ratio, or the box of its kind. */
function capaDe(post: ChatMessage): { item: MediaItem | undefined; racio: number; mais: number } {
  const tipo = tipoDaPublicacao(post.payload)
  const video = videoDaPublicacao(post.payload)
  const imagens = imagensDaPublicacao(post.payload)
  if (tipo === "video" && video) return { item: video, racio: racioDoItem(video), mais: imagens.length }
  if (tipo === "foto" && imagens[0]) return { item: imagens[0], racio: racioDoItem(imagens[0]), mais: imagens.length - 1 }
  if (tipo === "texto-curto" || tipo === "texto-longo") return { item: undefined, racio: formaDoTexto(post.payload, post.sender).racio, mais: 0 }
  return { item: undefined, racio: RACIO_SEM_MIDIA[tipo as keyof typeof RACIO_SEM_MIDIA] ?? 1, mais: 0 }
}

/** Target row height of the grid, and the gap between tiles. */
const ALVO = 300
const INTERVALO = 16
/** A tile's padding and border around its picture box (`.ladrilho` in vistasDoFeed.css): 12 px and 1 px each side. */
const MOLDURA = 26

/**
 * The Grid view (mockup 1-bento, rebuilt as justified rows by the rule
 * of 08/12/2026: media is never cropped).
 *
 * Tiles go in feed order into rows; each tile's picture box keeps the
 * picture's own ratio (bounded for extreme shapes, letterboxed inside), and a
 * row is scaled so its tiles fill the width. No dense packing: reading order
 * and tab order are the feed order. A click on a tile opens it in Focus.
 */
export function FeedGrelha({
  fonte,
  accoes,
  onAbrir,
}: {
  fonte: FonteDoFeed
  accoes: AccoesDoFeed
  onAbrir: (post: ChatMessage) => void
}): React.JSX.Element {
  const [janela, setJanela] = useState(JANELA_DO_FEED)
  const { prefs } = usePrefs()
  const previsao = { ligada: prefs.previsaoDeVideo, movimentoReduzido: useMovimentoReduzido() }
  const [ref, largura] = useLargura(1100)
  const visiveis = fonte.posts.slice(0, janela)
  const capas = useMemo(() => new Map(visiveis.map((post) => [chaveDaPublicacao(post), capaDe(post)])), [visiveis])
  const filas = useMemo(
    // The boxes share a row height; each tile adds its frame around its box.
    // Laid out as boxes with the frames counted as gap, then each tile is box + frame wide.
    () =>
      disporFilas(
        visiveis.map((post) => ({ id: chaveDaPublicacao(post), racio: capas.get(chaveDaPublicacao(post))?.racio ?? 1 })),
        largura - MOLDURA,
        ALVO,
        INTERVALO + MOLDURA,
      ),
    [visiveis, capas, largura],
  )
  const porChave = new Map(visiveis.map((post) => [chaveDaPublicacao(post), post]))
  return (
    <div className="feed-grelha" ref={ref}>
      {/* A list of tiles, in rows: the rows are layout only (role none), so the list
          owns the tiles directly and reading order is feed order. */}
      <div className="grelha-filas" role="list" aria-label={strings.feed.grelha}>
        {filas.map((fila, f) => (
          <div key={f} className="grelha-fila" role="none" style={{ gap: INTERVALO }}>
          {fila.itens.map((disposto) => {
            const post = porChave.get(disposto.id) as ChatMessage
            const capa = capas.get(disposto.id) ?? { item: undefined, racio: 1, mais: 0 }
            const caixa = caixaDoItem(disposto.racio)
            const nome = fonte.nameFor(post.sender)
            const envolvimento = fonte.engagement.get(post.payload.id ?? "") ?? NO_ENGAGEMENT
            const tipo = tipoDaPublicacao(post.payload)
            const abrir = (): void => onAbrir(post)
            return (
              <div
                key={disposto.id}
                role="listitem"
                data-ladrilho={disposto.id}
                className={`ladrilho tipo-${tipo}`}
                style={{ flex: "none", width: `${((disposto.largura + MOLDURA) / largura) * 100}%` }}
              >
                <CabecalhoDaPublicacao post={post} fonte={fonte} accoes={accoes} />
                {capa.item ? (
                  <div className="ladrilho-caixa" style={{ aspectRatio: String(caixa) }} onClick={(e) => (e.target as HTMLElement).closest("button") === null && abrir()}>
                    <MidiaInteira item={capa.item} previsao={previsao} />
                    {capa.mais > 0 && <span className="ladrilho-mais">{strings.feed.maisMidia(capa.mais)}</span>}
                  </div>
                ) : tipo === "texto-curto" || tipo === "texto-longo" ? (
                  // Text among media, in the shape its words pick (profile mockup, 12/2026).
                  <div className="ladrilho-caixa ladrilho-texto" style={{ aspectRatio: String(caixa) }} onClick={abrir}>
                    <LadrilhoDeTexto post={post} />
                  </div>
                ) : null}
                <button type="button" className="ladrilho-abrir" aria-label={strings.feed.abrir(nome, inicioDaPublicacao(post.payload))} onClick={abrir}>
                  {capa.item || (tipo !== "texto-curto" && tipo !== "texto-longo") ? <span className="ladrilho-legenda">{inicioDaPublicacao(post.payload, 140)}</span> : null}
                </button>
                <div className="ladrilho-rodape">
                  <ResumoDeReaccoes reaccoes={envolvimento.reaccoes} />
                  <span className="ladrilho-comentarios">{strings.feed.comentarios(envolvimento.comments.length)}</span>
                </div>
              </div>
            )
          })}
          </div>
        ))}
      </div>
      {fonte.posts.length > janela && (
        <button type="button" className="link-button" onClick={() => setJanela((n) => n + JANELA_DO_FEED)}>
          {strings.social.olderPosts}
        </button>
      )}
    </div>
  )
}
