import { useCallback } from "react"
import { strings } from "../strings.js"
import { useConfirmar } from "./useConfirmar.js"

/**
 * The question before something written and not sent is lost (L-7, L-11). For
 * the exits that do not say "Cancel": Esc, a click outside, "Close", another
 * thing opened over it. `true` means the person lets it go.
 */
export function useAskDiscard(): () => Promise<boolean> {
  const ask = useConfirmar()
  return useCallback(
    () =>
      ask({
        titulo: strings.confirmar.discardWritten,
        corpo: strings.confirmar.discardWrittenBody,
        verbo: strings.confirmar.descartar,
        destructive: true,
      }),
    [ask],
  )
}
