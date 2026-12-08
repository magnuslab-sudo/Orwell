import { useId, useState } from "react"
import { strings } from "../../strings.js"
import { AddBotDialog, type BotProfile, type MarketplaceCommunity } from "./AddBotDialog.js"
import { BotCard } from "./BotCard.js"
import { MARKETPLACE_SECTIONS, NO_ENTITLEMENTS, itemsOf, type MarketplaceEntitlements, type MarketplaceItem, type MarketplaceSectionId } from "./catalogue.js"
import { officialBotReadsTheWeb, type OfficialBotEntry, type OfficialBotId } from "@enclave/protocol"
import type { LocalBotStatus } from "../../bridge.js"
import { InstalledBots } from "./InstalledBots.js"

export interface MarketplaceProps {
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
}

/**
 * The Marketplace destination: a row of section tabs over the section's items.
 *
 * Tabs follow the WAI-ARIA tabs pattern with automatic activation: arrows move
 * and choose, Home and End go to the edges, and only the chosen tab is in the
 * Tab order. The sections come from `MARKETPLACE_SECTIONS`; a live section
 * shows its items, a coming-soon one shows one sentence and nothing to press.
 */
export function Marketplace({ communities, localBots, initialSection, entitlements = NO_ENTITLEMENTS }: MarketplaceProps): React.JSX.Element {
  const text = strings.marketplace
  const base = useId()
  const [open, setOpen] = useState<MarketplaceSectionId>(initialSection ?? MARKETPLACE_SECTIONS[0]!.id)
  const [adding, setAdding] = useState<OfficialBotId | null>(null)
  const [editing, setEditing] = useState<{ id: string; entry: OfficialBotEntry; avatarDataUrl?: string } | null>(null)
  const edit = (id: string): void => {
    void localBots?.details(id).then((found) => {
      if (found) setEditing({ id, ...found })
    })
  }
  const addable = localBots ? communities.filter((c) => c.canAdd) : []
  const tabId = (id: MarketplaceSectionId): string => `${base}-tab-${id}`
  const panelId = (id: MarketplaceSectionId): string => `${base}-panel-${id}`

  const onTabKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const ids = MARKETPLACE_SECTIONS.map((s) => s.id)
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

  const card = (item: MarketplaceItem): React.JSX.Element => (
    <li key={item.id}>
      {localBots?.network === false && officialBotReadsTheWeb(item.bot) ? (
        <BotCard item={item} unavailable={text.needsDesktop} />
      ) : (
        <BotCard item={item} {...(addable.length > 0 ? { onAdd: () => setAdding(item.bot) } : {})} />
      )}
    </li>
  )

  return (
    /* The same shell as Settings: a `.main` with its top bar, and the body in the
       area that scrolls. */
    <main className="main marketplace-main" aria-labelledby={`${base}-title`}>
      <header className="topbar">
        <h1 id={`${base}-title`}>{text.title}</h1>
      </header>
      <div className="marketplace">
      <p className="marketplace-lead">{text.lead}</p>
      <div className="marketplace-tabs" role="tablist" aria-label={text.sectionsLabel} aria-orientation="horizontal" onKeyDown={onTabKey}>
        {MARKETPLACE_SECTIONS.map((s) => (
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
            {text.sections[s.id]}
          </button>
        ))}
      </div>
      {/* One panel per tab, so every `aria-controls` names an element; only the open one shows. */}
      {MARKETPLACE_SECTIONS.map((s) => (
        <div key={s.id} id={panelId(s.id)} role="tabpanel" aria-labelledby={tabId(s.id)} className="marketplace-panel" tabIndex={0} hidden={s.id !== open}>
          {s.id !== open ? null : s.status === "coming-soon" ? (
            <div className="marketplace-soon">
              <h2>{text.comingSoon}</h2>
              <p>{text.soon[s.id as keyof typeof text.soon]}</p>
            </div>
          ) : (
            <>
              {s.id === "bots" && localBots && (
                <InstalledBots
                  bots={localBots.statuses}
                  channelName={(channel) => communities.find((c) => c.channel === channel)?.name ?? channel}
                  onRemove={localBots.remove}
                  onEnabled={localBots.setEnabled}
                  onEdit={edit}
                />
              )}
              <ul className="marketplace-grid">{itemsOf(s.id).map(card)}</ul>
            </>
          )}
        </div>
      ))}
      {adding && (
        <AddBotDialog
          bot={adding}
          communities={addable}
          save={async (entry, profile) => {
            await localBots!.install(entry, profile)
            setOpen("bots")
          }}
          entitlements={entitlements}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && localBots && (
        <AddBotDialog
          bot={editing.entry.bot}
          communities={communities.filter((c) => c.channel === editing.entry.channel)}
          editing={editing}
          save={(entry, profile) => localBots.update(editing.id, entry, profile)}
          entitlements={entitlements}
          onClose={() => setEditing(null)}
        />
      )}
      </div>
    </main>
  )
}
