import type { PedidoDePublicacao } from "@enclave/bot"
import { OFFICIAL_BOT_SENDS_PER_MINUTE, type OfficialBotEntry, type OfficialBotsFile } from "@enclave/protocol"
import type { StateStore } from "./state.js"
import { githubAdapter, startGithub, type WebhookServer } from "./github.js"
import { REAL_CLOCK, type PluginContext, type RunningPlugin, type Clock } from "./plugin.js"
import { RateCap } from "./rateCap.js"
import { startRss } from "./rss.js"
import { startUptime } from "./uptime.js"
import { startWelcome, type Community } from "./welcome.js"

/**
 * The host: one process, one bot account, every configured bot as a plugin.
 *
 * One account per process is the unit the server already knows (one member,
 * one vault, one queue). Several plugins in it share the account's send cap:
 * one `RateCap` per community, so two plugins in the same community never add up
 * past the cap.
 */
export interface HostOptions {
  file: OfficialBotsFile
  /** Where the posts go. In production, the `Bot` of `@enclave/bot`. */
  outlet: { publicar(request: PedidoDePublicacao): Promise<{ id: string }> }
  store: StateStore
  /** Members and reactions, for the welcome bot. */
  community?: Community
  fetch?: typeof fetch
  clock?: Clock
  now?: () => number
  log?: (line: string) => void
  /** `GITHUB_TOKEN`, read by the CLI from the environment. Never from the config file. */
  githubToken?: string
  /** Seconds before the first read of each source. Default 5 s, so the bot is online first. */
  firstDelayMs?: number
  perMinute?: number
  /** The GitHub webhook receiver. The hosted runtime gives it; the app has none. */
  webhookServer?: WebhookServer
}

export function startHost(options: HostOptions): RunningPlugin {
  const clock = options.clock ?? REAL_CLOCK
  const now = options.now ?? (() => Date.now())
  const log = options.log ?? ((line: string) => console.log(`${new Date().toISOString()} ${line}`))
  const fetcher = options.fetch ?? fetch
  const firstDelayMs = options.firstDelayMs ?? 5_000
  const caps = new Map<string, RateCap>()
  const capOf = (channel: string): RateCap => {
    let cap = caps.get(channel)
    if (!cap) caps.set(channel, (cap = new RateCap(options.perMinute ?? OFFICIAL_BOT_SENDS_PER_MINUTE, clock, now)))
    return cap
  }

  const running = options.file.bots.map((entry, index): RunningPlugin => {
    const context = <E extends OfficialBotEntry>(e: E): PluginContext<E> => ({
      entry: e,
      state: options.store.scope(`${e.bot}:${e.channel}:${e.rooms.join(",")}`),
      fetch: fetcher,
      now,
      clock,
      log: (line) => log(`[${index + 1} ${e.bot}] ${line}`),
      async post(text, extra) {
        const rooms = extra?.room !== undefined ? [extra.room] : e.rooms.length > 0 ? e.rooms : [undefined]
        const ids: string[] = []
        for (const room of rooms) {
          await capOf(e.channel).turn()
          const { id } = await options.outlet.publicar({
            channel: e.channel,
            text: text.slice(0, 16_000),
            ...(room === undefined ? {} : { room: room }),
            ...(extra?.mentions && extra.mentions.length > 0 ? { mentions: extra.mentions } : {}),
          })
          ids.push(id)
        }
        return ids
      },
    })
    switch (entry.bot) {
      case "rss":
        return startRss(context(entry), firstDelayMs)
      case "github":
        return startGithub(context(entry), githubAdapter(fetcher, now, options.githubToken), firstDelayMs, options.webhookServer)
      case "uptime":
        return startUptime(context(entry), firstDelayMs)
      case "welcome": {
        if (!options.community) throw new Error("the welcome bot needs the session")
        const base = options.community
        // A role change is a send too: it waits for its place under the same cap.
        const community: Community = {
          ...base,
          members: (channel) => base.members(channel),
          onMembersChanged: (listener) => base.onMembersChanged(listener),
          onReaction: (listener) => base.onReaction(listener),
          rolesOf: (channel, account) => base.rolesOf(channel, account),
          assignRoles: async (channel, account, roles) => {
            await capOf(channel).turn()
            await base.assignRoles(channel, account, roles)
          },
          deleteOwn: async (channel, id) => {
            await capOf(channel).turn()
            await base.deleteOwn(channel, id)
          },
        }
        return startWelcome(context(entry), community)
      }
    }
  })
  return {
    async stop() {
      await Promise.all(running.map((plugin) => plugin.stop()))
      options.store.flushNow()
    },
  }
}
