import { useEffect, useRef, useState } from "react"
import { REACCOES_DO_MURAL } from "@enclave/client-core"
import { strings } from "../../strings.js"

type NomeDaReaccao = keyof typeof strings.feed.reaccoes

/**
 * The fixed set of seven (decision 4, 30/11/2026): Like, Love, Care,
 * Haha, Wow, Sad, Angry. The emoji are the ones the fold reads
 * (`REACCOES_DO_MURAL` in client-core), in the same order.
 */
export const REACCOES: readonly { emoji: string; nome: NomeDaReaccao }[] = REACCOES_DO_MURAL.map((emoji, i) => ({
  emoji,
  nome: (["like", "love", "care", "haha", "wow", "sad", "angry"] as const)[i] as NomeDaReaccao,
}))

const nomeDe = (emoji: string): string => {
  const reaccao = REACCOES.find((r) => r.emoji === emoji || r.emoji.replace("️", "") === emoji.replace("️", ""))
  return reaccao ? strings.feed.reaccoes[reaccao.nome] : emoji
}

/** How long a finger stays down before the set opens. */
const TOQUE_LONGO_MS = 500
/** How long the pointer rests on the button before the set opens. */
const PAIRAR_MS = 450

/**
 * React to a post or a comment.
 *
 * A tap gives Like; tapping again with a reaction on takes it back (the host
 * gets the same emoji and decides). A long press (touch) or a short hover
 * (mouse) opens the seven; for the keyboard and screen readers a small
 * "More reactions" button next to it opens the same set. Escape closes it.
 */
export function BotaoDeReaccao({
  minha,
  total,
  onEscolher,
  compacto = false,
}: {
  /** This account's reaction, or null. */
  minha: string | null
  /** Everyone who reacted, any reaction. */
  total: number
  onEscolher: (emoji: string) => void
  /** In a comment: smaller, and no count while it is zero. */
  compacto?: boolean
}): React.JSX.Element {
  const [aberto, setAberto] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** The click that ends a long press is not a tap. */
  const engolirClique = useRef(false)
  const conjunto = useRef<HTMLDivElement | null>(null)

  const parar = (): void => {
    if (temporizador.current) clearTimeout(temporizador.current)
    temporizador.current = null
  }
  useEffect(() => parar, [])
  useEffect(() => {
    if (aberto) conjunto.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true })
  }, [aberto])

  const escolher = (emoji: string): void => {
    setAberto(false)
    onEscolher(emoji)
  }
  // Like keeps the words the List always had ("Like", "Take back the like").
  const rotulo = minha === null ? strings.social.like : minha === "👍" ? strings.social.likeUndo : strings.feed.retirarReaccao(nomeDe(minha))

  return (
    <span
      className={compacto ? "reagir compacto" : "reagir"}
      onMouseLeave={() => {
        parar()
      }}
    >
      <button
        type="button"
        className={minha ? "cartao-accao reagir-botao on" : "cartao-accao reagir-botao"}
        aria-pressed={minha !== null}
        aria-label={rotulo}
        title={rotulo}
        onPointerDown={(evento) => {
          // A mouse has hover; a finger or a pen holds.
          if (evento.pointerType === "mouse") return
          parar()
          temporizador.current = setTimeout(() => {
            engolirClique.current = true
            setAberto(true)
          }, TOQUE_LONGO_MS)
        }}
        onPointerUp={parar}
        onPointerCancel={parar}
        onMouseEnter={() => {
          parar()
          temporizador.current = setTimeout(() => setAberto(true), PAIRAR_MS)
        }}
        onClick={() => {
          parar()
          if (engolirClique.current) {
            engolirClique.current = false
            return
          }
          setAberto(false)
          onEscolher(minha ?? "👍")
        }}
      >
        <span className="reagir-icone" aria-hidden="true">
          {minha ?? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round">
              <path d="M7 21V10l5-7a2.2 2.2 0 0 1 2 2.4L13.2 9H19a2 2 0 0 1 2 2.4l-1.6 7.2A2.4 2.4 0 0 1 17 21Z" />
              <path d="M7 10H3v11h4" />
            </svg>
          )}
        </span>
        {(!compacto || total > 0) && (
          <span className="cartao-contagem" aria-hidden="true">
            {total}
          </span>
        )}
      </button>
      <button
        type="button"
        className="reagir-mais"
        aria-label={strings.feed.maisReaccoes}
        title={strings.feed.maisReaccoes}
        aria-expanded={aberto}
        aria-haspopup="true"
        onClick={() => setAberto((a) => !a)}
      >
        <span aria-hidden="true">+</span>
      </button>
      {aberto && (
        <div
          ref={conjunto}
          className="reagir-conjunto"
          role="toolbar"
          aria-label={strings.feed.maisReaccoes}
          onKeyDown={(evento) => {
            const botoes = [...(conjunto.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
            const actual = botoes.findIndex((b) => b === document.activeElement)
            if (evento.key === "Escape") {
              evento.preventDefault()
              setAberto(false)
            } else if (evento.key === "ArrowRight" || evento.key === "ArrowLeft") {
              evento.preventDefault()
              const passo = evento.key === "ArrowRight" ? 1 : -1
              botoes[(actual + passo + botoes.length) % botoes.length]?.focus()
            }
          }}
          onMouseLeave={() => setAberto(false)}
        >
          {REACCOES.map((reaccao) => (
            <button
              key={reaccao.emoji}
              type="button"
              className={reaccao.emoji === minha ? "reagir-opcao on" : "reagir-opcao"}
              aria-label={strings.feed.reaccoes[reaccao.nome]}
              aria-pressed={reaccao.emoji === minha}
              title={strings.feed.reaccoes[reaccao.nome]}
              onClick={() => escolher(reaccao.emoji)}
            >
              <span aria-hidden="true">{reaccao.emoji}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  )
}
