import { useId, useState } from "react"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { strings, traduzirErro, translateError } from "../../strings.js"
import type { LocalBotStatus } from "../../bridge.js"
import { BotGlyph, botTileStyle } from "./botVisual.js"

/**
 * The Marketplace's own column (12/2026): "My bots", grouped by community,
 * with each bot's status, its On/Off switch, and a click that opens its
 * settings. Under them the bots' notices, and "Suggest a bot" at the bottom.
 * On a computer it is the left column of the page; on a phone it is the
 * "Installed" tab.
 *
 * The status is a dot AND words (never only a colour): green running, grey off
 * or stopped, amber starting or waiting, red error. A change of status is
 * announced (`role="status"` on each line).
 */
export function BotsColumn({
  bots,
  channelName,
  onEnabled,
  onOpen,
  onSuggest,
  asTab = false,
}: {
  bots: LocalBotStatus[]
  channelName: (channel: string) => string
  onEnabled: (id: string, on: boolean) => Promise<void>
  onOpen: (id: string) => void
  /** Opens the official Orwell community. Absent (no official community here): no button. */
  onSuggest?: (() => void) | undefined
  /** On a phone the column is the panel of a tab: no landmark of its own, the tab names it. */
  asTab?: boolean
}): React.JSX.Element {
  const text = strings.marketplace
  const heading = useId()
  const [error, setError] = useState<string | null>(null)
  const groups = new Map<string, LocalBotStatus[]>()
  for (const bot of bots) groups.set(bot.channel, [...(groups.get(bot.channel) ?? []), bot])
  const notices = bots.filter((bot) => bot.status === "error" || bot.status === "waiting")

  const body = (
    <>
      <h2 id={heading} className="marketplace-coluna-titulo">
        {text.column.title}
      </h2>
      {bots.length === 0 ? (
        <p className="hint">{text.column.empty}</p>
      ) : (
        [...groups].map(([channel, list]) => (
          <section key={channel} className="marketplace-coluna-grupo" aria-label={channelName(channel)}>
            <h3>{channelName(channel)}</h3>
            <ul>
              {list.map((bot) => {
                const nameId = `${heading}-${bot.id}-name`
                return (
                  <li key={bot.id} className="marketplace-bot-linha">
                    <button type="button" className="marketplace-bot-abrir" aria-label={text.column.openSettings(bot.name)} onClick={() => onOpen(bot.id)}>
                      <span className="marketplace-bot-cara" style={botTileStyle(bot.bot)}>
                        <BotGlyph bot={bot.bot} size={16} />
                      </span>
                      <span className="marketplace-bot-texto">
                        <strong id={nameId}>{bot.name}</strong>
                        <span className={`marketplace-status marketplace-status-${bot.status}`} role="status">
                          <span className="marketplace-ponto" aria-hidden="true" />
                          {text.installed.status[bot.status]}
                        </span>
                        {/* Every bot here runs on this device (1.4.11): hosting is not open yet. */}
                        <span className="marketplace-chip-local">{text.column.runsHere}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      className={bot.enabled ? "marketplace-switch on" : "marketplace-switch"}
                      aria-checked={bot.enabled}
                      aria-label={text.installed.switchLabel}
                      aria-describedby={nameId}
                      onClick={() => {
                        setError(null)
                        onEnabled(bot.id, !bot.enabled).catch((caught: unknown) => setError(traduzirErro(caught)))
                      }}
                    >
                      <span className="marketplace-switch-knob" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
      {error && (
        <p className="error" role="alert">
          <TextoDeErro texto={error} />
        </p>
      )}
      {notices.length > 0 && (
        <section className="marketplace-avisos" aria-label={text.column.notices}>
          <h3>{text.column.notices}</h3>
          <ul>
            {notices.map((bot) => (
              <li key={bot.id} className={`marketplace-aviso marketplace-aviso-${bot.status}`}>
                <button type="button" className="marketplace-aviso-abrir" onClick={() => onOpen(bot.id)}>
                  {bot.status === "error" ? text.column.noticeError(bot.name) : text.column.noticeWaiting(bot.name)}
                </button>
                {bot.status === "error" && bot.error && (
                  <span className="marketplace-status-error">
                    <TextoDeErro texto={translateError(bot.error)} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {onSuggest && (
        <div className="marketplace-sugerir">
          <button type="button" className="ghost wide" onClick={onSuggest}>
            {text.column.suggest}
          </button>
          <p className="hint">{text.column.suggestHint}</p>
        </div>
      )}
    </>
  )
  return asTab ? (
    <div className="marketplace-coluna marketplace-coluna-separador">{body}</div>
  ) : (
    <aside className="marketplace-coluna" aria-label={text.column.label}>
      {body}
    </aside>
  )
}
