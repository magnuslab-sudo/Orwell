import { useId } from "react"
import { prepararFolhaDaAurora } from "../../folha-da-aurora.js"
import { usePrefs } from "../../hooks/usePrefs.js"
import { strings } from "../../strings.js"
import { TEMA_POR_OMISSAO } from "../../tema-cedo.js"
import { ThemeGlyph, themeTileStyle } from "./botVisual.js"
import type { ThemeItem } from "./catalogue.js"

/**
 * One theme as a tile (1.4.11): the colours of the bot tiles, its name and one
 * line, and one button. "Apply" puts the theme on this device at once;
 * "Remove" goes back to the default (Dark). A theme is a choice about this
 * device, like in Settings: nothing is sent to the account.
 *
 * The tile is not the button here, unlike a bot's: it holds a state ("In use")
 * and an action that changes the whole app, so the action is named.
 */
export function ThemeTile({ item }: { item: ThemeItem }): React.JSX.Element {
  const text = strings.marketplace.themes
  const theme = text[item.theme]
  const { prefs, setPreferencia } = usePrefs()
  const emUso = prefs.tema === item.theme
  const nameId = useId()
  const whatId = useId()
  const accao = emUso ? text.remove : text.apply
  return (
    <div className="marketplace-tile marketplace-tile-tema" style={themeTileStyle(item.theme)} data-theme-item={item.theme} role="group" aria-labelledby={nameId} aria-describedby={whatId}>
      <span className="marketplace-tile-top">
        <span className="marketplace-tile-glyph">
          <ThemeGlyph />
        </span>
        {emUso ? <span className="marketplace-tile-badge">{text.inUse}</span> : item.official && <span className="marketplace-tile-badge">{strings.marketplace.official}</span>}
      </span>
      <span className="marketplace-tile-text">
        <span className="marketplace-tile-name" id={nameId}>
          {theme.name}
        </span>
        <span className="marketplace-tile-what" id={whatId}>
          {theme.what}
        </span>
      </span>
      <button
        type="button"
        className="marketplace-tile-accao"
        aria-label={`${accao} ${theme.name}`}
        onClick={() => setPreferencia({ tema: emUso ? TEMA_POR_OMISSAO : item.theme })}
        // The Aurora sheet is its own file: fetched when the pointer or focus reaches the button (as in Settings).
        {...(item.theme === "aurora" ? { onPointerEnter: () => prepararFolhaDaAurora(), onFocus: () => prepararFolhaDaAurora() } : {})}
      >
        {accao}
      </button>
    </div>
  )
}
