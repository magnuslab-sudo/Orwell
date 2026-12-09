import { useId, useState } from "react"
import { strings } from "../../strings.js"
import { AddBotDialog, type BotProfile, type MarketplaceCommunity } from "./AddBotDialog.js"
import { BotTile } from "./BotCard.js"
import { BotInfoSheet } from "./BotInfoSheet.js"
import { BotsColumn } from "./BotsColumn.js"
import { ThemeTile } from "./ThemeTile.js"
import { MARKETPLACE_SECTIONS, NO_ENTITLEMENTS, itemsOf, type BotItem, type MarketplaceEntitlements, type MarketplaceItem, type MarketplaceSectionId } from "./catalogue.js"
import { officialBotReadsTheWeb, type OfficialBotEntry } from "@enclave/protocol"
import type { LocalBotStatus } from "../../bridge.js"
export interface MarketplaceProps {
  /** Drawn under the title, inside this screen (1.4.11): the phone's Explore | Marketplace switch. */
  antes?: React.ReactNode
  /** The person's communities. Those with `canAdd` false are shown nowhere in the add flow. */
  communities: MarketplaceCommunity[]
  /**
   * The bots on this device: their status, install and remove. Absent: this
   * app cannot run bots (an older host), and the catalogue is read only.
   */
  localBots?: {
    /** False in a browser: bots that read the web are shown, and need the desktop app. Absent: true. */
    network?: boolean
    statuses: LocalBotStatus[]
    install: (entry: OfficialBotEntry, profile: BotProfile) => Promise<void>
    details: (id: string) => Promise<{ entry: OfficialBotEntry; avatarDataUrl?: string } | null>
    update: (id: string, entry: OfficialBotEntry, profile: BotProfile) => Promise<void>
    setEnabled: (id: string, on: boolean) => Promise<void>
    remove: (id: string) => Promise<void>
  }
  /** The tab open at first. Default: the first section (Featured). */
  initialSection?: MarketplaceSectionId
  /** What the account has paid for. Default: nothing, which is everyone today. */
  entitlements?: MarketplaceEntitlements
  /** The phone layout: "My bots" is the Installed tab instead of a column. */
  telemovel?: boolean
  /** "Suggest a bot": opens the official Orwell community. Absent: no button. */
  onSuggest?: () => void
}

/** A tab of the page: the catalogue's sections, and on a phone "Installed". */
type Aba = MarketplaceSectionId | "installed"

/**
 * The Marketplace destination: a row of section tabs over the section's items.
 *
 * Tabs follow the WAI-ARIA tabs pattern with automatic activation: arrows move
 * and choose, Home and End go to the edges, and only the chosen tab is in the
 * Tab order. The sections come from `MARKETPLACE_SECTIONS`; a live section
 * shows its items, a coming-soon one shows one sentence and nothing to press.
 */
export function Marketplace({
  antes,
  communities,
  localBots,
  initialSection,
  entitlements = NO_ENTITLEMENTS,
  telemovel = false,
  onSuggest,
}: MarketplaceProps): React.JSX.Element {
  const text = strings.marketplace
  const base = useId()
  const [open, setOpen] = useState<Aba>(initialSection ?? MARKETPLACE_SECTIONS[0]!.id)
  const [adding, setAdding] = useState<BotItem | null>(null)
  /** A tile whose setup cannot open here: the short sheet that says why. */
  const [info, setInfo] = useState<{ item: BotItem; reason: "app" | "readOnly" } | null>(null)
  const [editing, setEditing] = useState<{ id: string; entry: OfficialBotEntry; avatarDataUrl?: string } | null>(null)
  const edit = (id: string): void => {
    void localBots?.details(id).then((found) => {
      if (found) setEditing({ id, ...found })
    })
  }
  const addable = localBots ? communities.filter((c) => c.canAdd) : []
  const tabId = (id: Aba): string => `${base}-tab-${id}`
  const panelId = (id: Aba): string => `${base}-panel-${id}`
  /** The tabs: the sections, then "Installed" on a phone (the column's place there). */
  const abas: { id: Aba; label: string }[] = [
    ...MARKETPLACE_SECTIONS.map((s) => ({ id: s.id as Aba, label: text.sections[s.id] })),
    ...(telemovel && localBots ? [{ id: "installed" as const, label: text.column.installedTab }] : []),
  ]

  const onTabKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const ids = abas.map((s) => s.id)
    const at = ids.indexOf(open)
    let next: number
    if (event.key === "ArrowLeft") next = (at - 1 + ids.length) % ids.length
    else if (event.key === "ArrowRight") next = (at + 1) % ids.length
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = ids.length - 1
    else return
    event.preventDefault()
    const id = ids[next]!
    setOpen(id)
    const tab = event.currentTarget.ownerDocument.getElementById(tabId(id))
    tab?.focus()
    // On a phone the row scrolls: the chosen tab comes fully into view.
    tab?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }

  /**
   * The whole tile opens the bot (12/2026). A bot that reads the web, in a
   * browser: the sheet with the rule and the downloads. Nowhere to add it: the
   * sheet that says who can. Otherwise: the setup.
   */
  const openItem = (item: BotItem): void => {
    if (localBots?.network === false && officialBotReadsTheWeb(item.bot)) setInfo({ item, reason: "app" })
    else if (addable.length === 0) setInfo({ item, reason: "readOnly" })
    else setAdding(item)
  }
  const card = (item: MarketplaceItem): React.JSX.Element => (
    <li key={item.id}>{item.kind === "theme" ? <ThemeTile item={item} /> : <BotTile item={item} onOpen={() => openItem(item)} />}</li>
  )
  const coluna = (asTab: boolean): React.JSX.Element | null =>
    localBots ? (
      <BotsColumn
        bots={localBots.statuses}
        channelName={(channel) => communities.find((c) => c.channel === channel)?.name ?? channel}
        onEnabled={localBots.setEnabled}
        onOpen={edit}
        onSuggest={onSuggest}
        asTab={asTab}
      />
    ) : null

  return (
    /* The same shell as Settings: a `.main` with its top bar, and the body in the
       area that scrolls. On a computer the page has its own left column. */
    <main className={telemovel ? "main marketplace-main" : "main marketplace-main com-coluna"} aria-labelledby={`${base}-title`}>
      <header className="topbar">
        <h1 id={`${base}-title`}>{text.title}</h1>
      </header>
      {antes}
      {!telemovel && coluna(false)}
      <div className="marketplace">
      <p className="marketplace-lead">{text.lead}</p>
      <div className="marketplace-tabs" role="tablist" aria-label={text.sectionsLabel} aria-orientation="horizontal" onKeyDown={onTabKey}>
        {abas.map((s) => (
          <button
            key={s.id}
            id={tabId(s.id)}
            type="button"
            role="tab"
            className="marketplace-tab"
            aria-selected={s.id === open}
            aria-controls={panelId(s.id)}
            tabIndex={s.id === open ? 0 : -1}
            onClick={(event) => {
              setOpen(s.id)
              event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" })
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      {/* One panel per tab, so every `aria-controls` names an element; only the open one shows. */}
      {abas.map(({ id }) => {
        const section = MARKETPLACE_SECTIONS.find((entry) => entry.id === id)
        return (
          <div key={id} id={panelId(id)} role="tabpanel" aria-labelledby={tabId(id)} className="marketplace-panel" tabIndex={0} hidden={id !== open}>
            {id !== open ? null : id === "installed" ? (
              coluna(true)
            ) : section?.status === "coming-soon" ? (
              <div className="marketplace-soon">
                <h2>{text.comingSoon}</h2>
                <p>{text.soon[id as keyof typeof text.soon]}</p>
              </div>
            ) : (
              <ul className="marketplace-grid">{itemsOf(id as MarketplaceSectionId).map(card)}</ul>
            )}
          </div>
        )
      })}
      {adding && (
        <AddBotDialog
          item={adding}
          communities={addable}
          save={async (entry, profile) => {
            await localBots!.install(entry, profile)
            if (telemovel) setOpen("installed")
          }}
          entitlements={entitlements}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && localBots && (
        <AddBotDialog
          item={itemDe(editing.entry.bot)}
          communities={communities.filter((c) => c.channel === editing.entry.channel)}
          editing={editing}
          save={(entry, profile) => localBots.update(editing.id, entry, profile)}
          onRemove={() => localBots.remove(editing.id)}
          entitlements={entitlements}
          onClose={() => setEditing(null)}
        />
      )}
      {info && <BotInfoSheet item={info.item} reason={info.reason} onClose={() => setInfo(null)} />}
      </div>
    </main>
  )
}

/** The catalogue item of an installed bot, for its setup panel. */
function itemDe(bot: OfficialBotEntry["bot"]): BotItem {
  return itemsOf("bots").find((item): item is BotItem => item.kind === "bot" && item.bot === bot)!
}
