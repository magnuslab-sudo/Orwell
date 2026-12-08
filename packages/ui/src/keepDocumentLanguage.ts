import { documentLanguage } from "./documentLanguage.js"
import { aoMudarLingua, linguaActual } from "./strings.js"

/** Sets `lang` on `root` now (en-GB or pt-PT), and again on each language switch. Returns the stop. */
export function keepDocumentLanguage(root: HTMLElement): () => void {
  const apply = (): void => {
    root.lang = documentLanguage(linguaActual())
  }
  apply()
  return aoMudarLingua(apply)
}
