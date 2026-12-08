import { OFFICIAL_BOT_IDS, OFFICIAL_BOT_NEEDS_DESKTOP, officialBotReadsTheWeb, type OfficialBotEntry, type OfficialBotId } from "@enclave/protocol"
import type { LocalBotProfile, LocalBotsManager, LocalBotStatus } from "./localManager.js"

/**
 * The bridge port of the bots on this device, the same for the web page and
 * the desktop main process (`bridge.localBots` in the app).
 *
 * `canRun` is the multi-tab rule: only the tab that owns the vault runs bots.
 * On the web it is "this tab still writes"; on the desktop there is one main
 * process, so it is "the vault is open". A tab that does not own the vault
 * gets `{ ok: false }` from `start` and `install`, and the list says the bots
 * are stopped (another tab runs them).
 */
export interface LocalBotsPort {
  /**
   * Whether bots here may connect outside Orwell. False in a browser (the
   * page's CSP and CORS): RSS, GitHub and uptime need the desktop app there.
   */
  network: boolean
  list(): Promise<LocalBotStatus[]>
  start(): Promise<{ ok: boolean }>
  install(entry: unknown, invite: string, profile?: LocalBotProfile): Promise<{ ok: boolean; id?: string }>
  details(id: string): Promise<{ entry: OfficialBotEntry; avatarDataUrl?: string } | null>
  update(id: string, entry: unknown, profile?: LocalBotProfile): Promise<{ ok: boolean }>
  setEnabled(id: string, on: boolean): Promise<{ ok: boolean }>
  remove(id: string): Promise<{ ok: boolean }>
  on(handler: (statuses: LocalBotStatus[]) => void): () => void
}

export function localBotsPort(manager: LocalBotsManager, canRun: () => boolean, options: { network?: boolean } = {}): LocalBotsPort {
  const network = options.network !== false
  /** A bot that reads the web, where bots have no network: refused before anything is made. */
  const refuseWithoutNetwork = (entry: unknown): void => {
    const bot = (entry as { bot?: unknown } | null)?.bot
    if (!network && OFFICIAL_BOT_IDS.includes(bot as OfficialBotId) && officialBotReadsTheWeb(bot as OfficialBotId)) throw new Error(OFFICIAL_BOT_NEEDS_DESKTOP)
  }
  return {
    network,
    list: async () => manager.statuses(),
    start: async () => {
      if (!canRun()) return { ok: false }
      await manager.startAll()
      return { ok: true }
    },
    install: async (entry, invite, profile) => {
      if (!canRun()) return { ok: false }
      refuseWithoutNetwork(entry)
      // Installing in a tab that never started (a fresh page) starts the others too.
      if (!manager.started) await manager.startAll()
      const id = await manager.install(entry as never, invite, profileOf(profile))
      return { ok: true, id }
    },
    details: async (id) => manager.details(id),
    update: async (id, entry, profile) => {
      if (!canRun()) return { ok: false }
      refuseWithoutNetwork(entry)
      await manager.update(id, entry as never, profileOf(profile))
      return { ok: true }
    },
    setEnabled: async (id, on) => {
      if (!canRun()) return { ok: false }
      await manager.setEnabled(id, on === true)
      return { ok: true }
    },
    remove: async (id) => {
      if (!canRun()) return { ok: false }
      await manager.remove(id)
      return { ok: true }
    },
    on: (handler) => manager.onChange(handler),
  }
}

/** Only a data URL of an image, under the avatar's size: what crosses the IPC is checked here. */
function profileOf(profile: unknown): LocalBotProfile {
  const avatar = (profile as { avatarDataUrl?: unknown } | undefined)?.avatarDataUrl
  return typeof avatar === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(avatar) && avatar.length <= 140_000 ? { avatarDataUrl: avatar } : {}
}
