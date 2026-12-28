import { useLayoutEffect, useRef, useState } from "react"
import { strings } from "../../strings.js"
import { CONTADOR_A_PARTIR_DE, MENSAGEM_MAX_CARACTERES } from "./Composer.js"

/** A finger and no mouse: the phone's virtual keyboard. The same test as the input bar (`Composer`). */
function comDedo(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(hover: none) and (pointer: coarse)").matches
}

/**
 * Fix a sentence already sent, in its place in the conversation, like Discord
 * (26/12/2026). It was a dialog until 1.4.19.
 *
 * A multi-line box, never an `<input>`: the value sanitisation of a single-line
 * input strips every line break, and the dialog showed and saved a message of
 * paragraphs as one line. The box opens with the exact text, markdown and line
 * breaks included, and grows with it.
 *
 * Keys, like Discord: Enter saves, Shift+Enter starts a new line, Esc cancels.
 * With a finger Enter starts a new line, like in the input bar, and the two
 * words under the box save and cancel.
 *
 * What saving does is the caller's: the same text closes and sends nothing (an
 * edit that fixes nothing would only put "(edited)" next to an unchanged
 * sentence), and an empty text asks to delete the message.
 *
 * The limit of a message is the input bar's, with the same counter (C-4,
 * 1.4.20): over it, saving says so and the text stays here. A message that was
 * already longer can be saved up to the length it had.
 *
 * No time window, by design, and with the edited mark always visible in the
 * conversation: what you gain from fixing a typo cannot be paid for with a
 * conversation that changes under someone who has already read it without noticing.
 */
export function EditarMensagem({
  texto,
  original = texto,
  onMudar,
  onGuardar,
  onClose,
}: {
  texto: string
  /** What the message has now, when the box opens with something else (a draft). */
  original?: string
  /** Each change, for the caller to keep: this box can be drawn again (C-1), and what was written must come back with it. */
  onMudar?: ((texto: string) => void) | undefined
  onGuardar: (texto: string) => void
  onClose: () => void
}): React.JSX.Element {
  const [valor, setValor] = useState(texto)
  const caixa = useRef<HTMLTextAreaElement>(null)

  /* The cursor at the end, and the box in view: arrow up opens the newest own
     message, which can be above the visible part of a long conversation. */
  useLayoutEffect(() => {
    const el = caixa.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
    el.scrollIntoView?.({ block: "nearest" })
  }, [])

  /* Grows with the text. The sheet caps the height and the box scrolls after it. */
  useLayoutEffect(() => {
    const el = caixa.current
    if (!el || el.scrollHeight === 0) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`
  }, [valor])

  const limite = Math.max(MENSAGEM_MAX_CARACTERES, original.trim().length)
  const passou = valor.trim().length > limite
  /** Saving was refused for its length: say it until the text fits. */
  const [recusada, setRecusada] = useState(false)
  const guardar = (): void => {
    setRecusada(passou)
    if (!passou) onGuardar(valor)
  }
  const dedo = comDedo()

  return (
    <form
      className="message-edicao"
      onSubmit={(event) => {
        event.preventDefault()
        guardar()
      }}
    >
      <textarea
        ref={caixa}
        className="message-edicao-caixa"
        aria-label={strings.chat.messageEditLabel}
        value={valor}
        rows={1}
        autoComplete="off"
        onChange={(event) => {
          setValor(event.target.value)
          onMudar?.(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === "Escape") {
            // Esc belongs to this box: not the room's "mark as read", not a reply to cancel.
            event.preventDefault()
            event.stopPropagation()
            onClose()
            return
          }
          if (event.key === "Enter" && !event.shiftKey && !dedo) {
            event.preventDefault()
            guardar()
          }
        }}
      />
      {recusada && passou && (
        <p className="message-edicao-dica" role="alert">
          {strings.chat.messageTooLong(limite)}
        </p>
      )}
      <p className="message-edicao-dica">
        {valor.length >= CONTADOR_A_PARTIR_DE && (
          <>
            <span className={passou ? "composer-contador passou" : "composer-contador"} aria-live="polite">
              {limite - valor.trim().length}
            </span>
            {" · "}
          </>
        )}
        {!dedo && <>{strings.chat.messageEditHintEsc} </>}
        <button type="button" className="message-edicao-accao" onClick={onClose}>
          {strings.chat.messageEditCancel}
        </button>
        {" · "}
        {!dedo && <>{strings.chat.messageEditHintEnter} </>}
        <button type="submit" className="message-edicao-accao">
          {strings.chat.messageEditSaveVerb}
        </button>
      </p>
    </form>
  )
}
