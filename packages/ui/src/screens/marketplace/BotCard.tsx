import { useId } from "react"
import type { OfficialBotId, OfficialBotManifest } from "@enclave/protocol"
import { strings } from "../../strings.js"
import { BotGlyph, botTileStyle } from "./botVisual.js"
import type { BotItem } from "./catalogue.js"

/**
 * One official bot as a tile (12/2026): its colour, its white glyph top left,
 * its name and one line bottom left. The whole tile is the button: there is no
 * separate "Add" button. What the click opens is the Marketplace's decision
 * (the setup, or a short sheet that says why the setup cannot open here).
 *
 * The name is the button's accessible name and the line is its description,
 * so a screen reader says "RSS feeds, button, Posts new items…".
 */
export function BotTile({ item, onOpen }: { item: BotItem; onOpen: () => void }): React.JSX.Element {
  const text = strings.marketplace
  const bot = text.bots[item.bot]
  const nameId = useId()
  const whatId = useId()
  return (
    <button
      type="button"
      className="marketplace-tile"
      style={botTileStyle(item.bot)}
      aria-labelledby={nameId}
      aria-describedby={whatId}
      data-bot={item.bot}
      onClick={onOpen}
    >
      <span className="marketplace-tile-top">
        <span className="marketplace-tile-glyph">
          <BotGlyph bot={item.bot} />
        </span>
        {item.official && <span className="marketplace-tile-badge">{text.official}</span>}
      </span>
      <span className="marketplace-tile-text">
        <span className="marketplace-tile-name" id={nameId}>
          {bot.name}
        </span>
        <span className="marketplace-tile-what" id={whatId}>
          {bot.what}
        </span>
      </span>
    </button>
  )
}

/**
 * The bot's permissions manifest: what it reads, what it sends, where it
 * connects, what it needs, where it runs. The same data the bot host enforces
 * (see `officialBots.ts`). The one card for every place that shows a bot's
 * permissions: the setup, the settings of an installed bot, the info sheets.
 *
 * Each group is a `dt` label on its own (semibold), with its items in a list
 * below it (phone) or in a second column (computer). The bullet is an element
 * inside the item, so it stays inside the card's padding.
 */
export function BotManifest({ manifest }: { manifest: OfficialBotManifest }): React.JSX.Element {
  const text = strings.marketplace
  const rows: [string, string[]][] = [
    [text.manifest.reads, manifest.reads.map((r) => text.manifest.read[r])],
    [text.manifest.sends, [...manifest.sends.map((s) => text.manifest.send[s]), text.manifest.rate(manifest.maxSendsPerMinute)]],
    [text.manifest.connects, manifest.network.length === 0 ? [text.manifest.networkNone] : manifest.network.map((n) => text.manifest.network[n])],
    [text.manifest.needs, [text.manifest.write, ...manifest.powers.map((p) => text.manifest.power[p] ?? p)]],
    [text.manifest.runs, [text.manifest.runsLocal, text.manifest.runsHosted]],
  ]
  return (
    <section className="marketplace-manifest marketplace-grupo" aria-label={text.manifest.label}>
      <h3 className="marketplace-grupo-titulo">{text.manifest.label}</h3>
      <dl>
        {rows.map(([term, values]) => (
          <div key={term} className="marketplace-manifest-row">
            <dt>{term}</dt>
            <dd>
              <ul>
                {values.map((value) => (
                  <li key={value}>
                    <span className="marketplace-manifest-bullet" aria-hidden="true" />
                    <span>{value}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** The top of the setup and of the sheets: the bot's tile colour, its glyph, its name and its line. */
export function BotHeaderTile({ bot, title, headingId }: { bot: OfficialBotId; title: string; headingId: string }): React.JSX.Element {
  return (
    <div className="marketplace-header-tile" style={botTileStyle(bot)}>
      <span className="marketplace-tile-glyph">
        <BotGlyph bot={bot} size={32} />
      </span>
      <span className="marketplace-header-tile-text">
        <h2 id={headingId}>{title}</h2>
        <span className="marketplace-tile-what">{strings.marketplace.bots[bot].what}</span>
      </span>
    </div>
  )
}
