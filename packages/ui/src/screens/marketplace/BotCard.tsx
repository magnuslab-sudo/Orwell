import { useId } from "react"
import { strings } from "../../strings.js"
import type { BotItem } from "./catalogue.js"

/**
 * One official bot: its name, what it does, and its permissions manifest
 * (what it reads, what it sends, where it connects, what it needs). The
 * manifest is the same data the bot host enforces; see `officialBots.ts`.
 *
 * `onAdd` absent: the person may not add a bot anywhere, and the card says
 * why instead of showing a button that does nothing.
 */
/** `unavailable`: why this bot cannot be added here (a browser), said in place of the button. */
export function BotCard({ item, onAdd, unavailable }: { item: BotItem; onAdd?: () => void; unavailable?: string }): React.JSX.Element {
  const text = strings.marketplace
  const bot = text.bots[item.bot]
  const titleId = useId()
  const { manifest } = item
  const rows: [string, string[]][] = [
    [text.manifest.reads, manifest.reads.map((r) => text.manifest.read[r])],
    [text.manifest.sends, [...manifest.sends.map((s) => text.manifest.send[s]), text.manifest.rate(manifest.maxSendsPerMinute)]],
    [text.manifest.connects, manifest.network.length === 0 ? [text.manifest.networkNone] : manifest.network.map((n) => text.manifest.network[n])],
    [text.manifest.needs, [text.manifest.write, ...manifest.powers.map((p) => text.manifest.power[p] ?? p)]],
    [text.manifest.runs, [text.manifest.runsLocal, text.manifest.runsHosted]],
  ]
  return (
    <article className="marketplace-card" aria-labelledby={titleId}>
      <header className="marketplace-card-header">
        <h3 id={titleId}>{bot.name}</h3>
        {item.official && <span className="marketplace-badge">{text.official}</span>}
      </header>
      <p className="marketplace-card-what">{bot.what}</p>
      <section className="marketplace-manifest" aria-label={text.manifest.label}>
        <dl>
          {rows.map(([term, values]) => (
            <div key={term} className="marketplace-manifest-row">
              <dt>{term}</dt>
              <dd>
                <ul>
                  {values.map((value) => (
                    <li key={value}>{value}</li>
                  ))}
                </ul>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <footer className="marketplace-card-actions">
        {unavailable ? (
          <p className="hint">{unavailable}</p>
        ) : onAdd ? (
          /* The visible words are the name; the bot's name is the description,
             so a screen reader says "Add to community, RSS feeds". */
          <button className="primary" type="button" aria-describedby={titleId} onClick={onAdd}>
            {text.add}
          </button>
        ) : (
          <p className="hint">{text.readOnly}</p>
        )}
      </footer>
    </article>
  )
}
