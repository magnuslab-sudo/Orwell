import { useId, useState } from "react"
import { TextoDeErro } from "../../components/TextoDeErro.js"
import { strings, traduzirErro, translateError } from "../../strings.js"
import type { LocalBotStatus } from "../../bridge.js"

/**
 * The bots that run on this device, with their status and "Remove bot".
 *
 * The status is said in words (never only a colour), and a change of status is
 * announced to a screen reader (`role="status"` on each line). An error shows
 * its code, like every error of the app.
 */
export function InstalledBots({
  bots,
  channelName,
  onRemove,
  onEnabled,
  onEdit,
}: {
  bots: LocalBotStatus[]
  channelName: (channel: string) => string
  onRemove: (id: string) => Promise<void>
  onEnabled: (id: string, on: boolean) => Promise<void>
  onEdit: (id: string) => void
}): React.JSX.Element | null {
  const text = strings.marketplace
  const heading = useId()
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (bots.length === 0) return null
  const remove = (id: string): void => {
    setRemoving(id)
    setError(null)
    onRemove(id).then(
      () => setRemoving(null),
      (caught: unknown) => {
        setRemoving(null)
        setError(caught instanceof Error && caught.message ? traduzirErro(caught) : translateError("the bot could not be removed"))
      },
    )
  }
  return (
    <section className="marketplace-installed" aria-labelledby={heading}>
      <h2 id={heading}>{text.installed.title}</h2>
      <p className="hint">{text.installed.lead}</p>
      <ul>
        {bots.map((bot) => (
          <li key={bot.id} className="marketplace-installed-row">
            <span className="marketplace-installed-name">
              <strong id={`${heading}-${bot.id}-name`}>{bot.name}</strong>
              <span className="hint">
                {text.bots[bot.bot].name} · {channelName(bot.channel)}
              </span>
            </span>
            <span className={`marketplace-status marketplace-status-${bot.status}`} role="status">
              {text.installed.status[bot.status]}
              {bot.status === "error" && bot.error && (
                <span className="marketplace-status-error">
                  <TextoDeErro texto={translateError(bot.error)} />
                </span>
              )}
            </span>
            {/* On/Off: a switch, named "Bot on" and described by the bot's name. */}
            <button
              type="button"
              role="switch"
              className={bot.enabled ? "marketplace-switch on" : "marketplace-switch"}
              aria-checked={bot.enabled}
              aria-label={text.installed.switchLabel}
              aria-describedby={`${heading}-${bot.id}-name`}
              onClick={() => {
                setError(null)
                onEnabled(bot.id, !bot.enabled).catch((caught: unknown) => setError(traduzirErro(caught)))
              }}
            >
              <span className="marketplace-switch-knob" aria-hidden="true" />
            </button>
            <span className="marketplace-installed-actions">
              <button type="button" className="ghost" aria-describedby={`${heading}-${bot.id}-name`} onClick={() => onEdit(bot.id)}>
                {text.installed.edit}
              </button>
              <button type="button" className="ghost" aria-describedby={`${heading}-${bot.id}-name`} disabled={removing === bot.id} onClick={() => remove(bot.id)}>
                {removing === bot.id ? text.installed.removing : text.installed.remove}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {error && (
        <p className="error" role="alert">
          <TextoDeErro texto={error} />
        </p>
      )}
    </section>
  )
}
