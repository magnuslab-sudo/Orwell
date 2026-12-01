import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react"
import {
  eCorRica,
  eLigacaoRica,
  eMarcaRica,
  eTipoDeBloco,
  lerRich,
  type BlocoRico,
  type CorridaRica,
  type RichDoc,
  type TipoDeBloco,
} from "@enclave/protocol"
import { desenharTexto, type Etiquetas } from "../../components/RichText.js"

/**
 * The formatted text of a post (`RichDoc`, feed plan §4.10).
 *
 * **The same doctrine as `RichText`.** A switch over block kinds and marks that
 * returns React elements. There is no markup string anywhere, no
 * `dangerouslySetInnerHTML`, no style attribute built from the payload: a colour
 * is a class for one of twelve NAMES, and each theme says what the name looks
 * like (`--tinta-<name>` in `tokens.css`). Whatever this version does not know
 * (a block kind, a mark, a colour) draws as a paragraph, no mark, the default ink.
 *
 * **Text still goes through `RichText`'s partition** (`desenharTexto`), so
 * mentions, room and role tags and bare addresses work inside formatted text.
 * A run with its own link draws its text as is, inside one link: no link inside
 * a link.
 *
 * **A link never hides where it goes.** The visible text can
 * be anything; the destination shows on hover, on keyboard focus and on a long
 * press, and screen readers hear it as the link's description. A long press only
 * shows it: the tap that ends it does not open the link.
 */
export function TextoRico({
  doc,
  nameFor,
  onMention,
  etiquetas,
  semLigacoes = false,
}: {
  /** The document, as stored. Validated here; `null` when it does not pass, and the caller draws the caption. */
  doc: RichDoc
  nameFor?: ((address: string) => string) | undefined
  onMention?: ((address: string) => void) | undefined
  etiquetas?: Etiquetas | undefined
  /** Links as plain text (new accounts, 1.3.26), as in `RichText`. */
  semLigacoes?: boolean | undefined
}): React.JSX.Element {
  const grupos = useMemo(() => agruparListas(doc.blocks), [doc])
  const opcoes: Opcoes = { nameFor, onMention, etiquetas, semLigacoes }
  return (
    <div className="texto-rico">
      {grupos.map((grupo, indice) => {
        if (grupo.lista) {
          const Lista = grupo.lista
          return (
            <Lista key={indice}>
              {grupo.blocos.map((bloco, i) => (
                <li key={i}>{desenharCorridas(bloco.runs, opcoes)}</li>
              ))}
            </Lista>
          )
        }
        const bloco = grupo.blocos[0] as BlocoRico
        return <Fragment key={indice}>{desenharBloco(tipoDe(bloco), bloco.runs, opcoes)}</Fragment>
      })}
    </div>
  )
}

/** The document of a payload, if it carries a readable one. Memoised by the caller. */
export function richDoPayload(payload: { rich?: unknown; poll?: unknown }): RichDoc | null {
  // Not with a poll (§2.3): the poll card says it, and the caption is the poll written out.
  if (payload.poll !== undefined) return null
  return lerRich(payload.rich)
}

interface Opcoes {
  nameFor: ((address: string) => string) | undefined
  onMention: ((address: string) => void) | undefined
  etiquetas: Etiquetas | undefined
  semLigacoes: boolean
}

const tipoDe = (bloco: BlocoRico): TipoDeBloco => (eTipoDeBloco(bloco.k) ? bloco.k : "p")

/** Consecutive `ul` (or `ol`) blocks are the items of one list. */
function agruparListas(blocos: readonly BlocoRico[]): { lista?: "ul" | "ol"; blocos: BlocoRico[] }[] {
  const grupos: { lista?: "ul" | "ol"; blocos: BlocoRico[] }[] = []
  for (const bloco of blocos) {
    const tipo = tipoDe(bloco)
    const ultimo = grupos[grupos.length - 1]
    if (tipo === "ul" || tipo === "ol") {
      if (ultimo?.lista === tipo) ultimo.blocos.push(bloco)
      else grupos.push({ lista: tipo, blocos: [bloco] })
    } else {
      grupos.push({ blocos: [bloco] })
    }
  }
  return grupos
}

function desenharBloco(tipo: TipoDeBloco, corridas: readonly CorridaRica[], opcoes: Opcoes): React.ReactNode {
  // An empty block is an empty line the author left: it keeps its height.
  const conteudo = corridas.length > 0 ? desenharCorridas(corridas, opcoes) : <br />
  switch (tipo) {
    // `h4`: below the post title (`h3`), so heading navigation stays truthful.
    case "title":
      return <h4 className="rico-titulo">{conteudo}</h4>
    case "large":
      return <p className="rico-grande">{conteudo}</p>
    case "quote":
      return <blockquote className="rico-citacao">{conteudo}</blockquote>
    default:
      return <p className="rico-paragrafo">{conteudo}</p>
  }
}

function desenharCorridas(corridas: readonly CorridaRica[], opcoes: Opcoes): React.ReactNode {
  return corridas.map((corrida, indice) => <Fragment key={indice}>{desenharCorrida(corrida, opcoes)}</Fragment>)
}

function desenharCorrida(corrida: CorridaRica, opcoes: Opcoes): React.ReactNode {
  const ligacao = !opcoes.semLigacoes && eLigacaoRica(corrida.a) ? corrida.a : undefined
  let no: React.ReactNode = ligacao
    ? corrida.t
    : desenharTexto(corrida.t, opcoes.nameFor, opcoes.onMention, opcoes.etiquetas, opcoes.semLigacoes)
  const marcas = new Set((corrida.m ?? []).filter(eMarcaRica))
  if (marcas.has("s")) no = <s>{no}</s>
  if (marcas.has("u")) no = <u>{no}</u>
  if (marcas.has("i")) no = <em>{no}</em>
  if (marcas.has("b")) no = <strong>{no}</strong>
  if (eCorRica(corrida.c)) no = <span className={`tinta-rica tinta-${corrida.c}`}>{no}</span>
  if (ligacao) no = <LigacaoRica href={ligacao}>{no}</LigacaoRica>
  return no
}

/** How long a touch must stay down to show the destination instead of opening the link. */
const TOQUE_LONGO_MS = 500

/**
 * A link that shows where it goes (decision 8).
 *
 * The tooltip is ours, not `title`: a `title` shows on hover only, never on
 * keyboard focus or touch. It closes with Escape (WCAG 1.4.13) and when the
 * pointer or focus leaves. The destination is also the link's description
 * (`aria-describedby`), so a screen reader says it after the text.
 */
function LigacaoRica({ href, children }: { href: string; children: React.ReactNode }): React.JSX.Element {
  const id = useId()
  const [visivel, setVisivel] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** The last long press showed the destination: the click that ends it does not navigate. */
  const engolirClique = useRef(false)

  const parar = (): void => {
    if (temporizador.current !== null) clearTimeout(temporizador.current)
    temporizador.current = null
  }
  useEffect(() => parar, [])

  return (
    <span className="ligacao-rica">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="linkified"
        aria-describedby={id}
        onMouseEnter={() => setVisivel(true)}
        onMouseLeave={() => setVisivel(false)}
        onFocus={() => setVisivel(true)}
        onBlur={() => setVisivel(false)}
        onKeyDown={(evento) => {
          if (evento.key === "Escape") setVisivel(false)
        }}
        onPointerDown={(evento) => {
          if (evento.pointerType !== "touch") return
          engolirClique.current = false
          parar()
          temporizador.current = setTimeout(() => {
            engolirClique.current = true
            setVisivel(true)
          }, TOQUE_LONGO_MS)
        }}
        onPointerUp={parar}
        onPointerCancel={parar}
        onClick={(evento) => {
          if (!engolirClique.current) return
          engolirClique.current = false
          evento.preventDefault()
        }}
      >
        {children}
      </a>
      <span id={id} role="tooltip" className="ligacao-rica-destino" hidden={!visivel}>
        {href}
      </span>
    </span>
  )
}
