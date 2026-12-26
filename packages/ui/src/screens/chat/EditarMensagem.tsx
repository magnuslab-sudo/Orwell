import { useLayoutEffect, useRef, useState } from "react"
import { strings } from "../../strings.js"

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
 * No time window, by design, and with the edited mark always visible in the
 * conversation: what you gain from fixing a typo cannot be paid for with a
 * conversation that changes under someone who has already read it without noticing.
 */
export function EditarMensagem({
  texto,
  onGuardar,
  onClose,
}: {
  texto: string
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

  const guardar = (): void => onGuardar(valor)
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
        onChange={(event) => setValor(event.target.value)}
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
      <p className="message-edicao-dica">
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
