import type { OfficialBotEntry } from "@enclave/protocol"
import type { PluginContext, RunningPlugin } from "./plugin.js"

type WelcomeEntry = Extract<OfficialBotEntry, { bot: "welcome" }>

/**
 * What the welcome bot may see and do in its community, and nothing more. The
 * host builds it from the session (see `runner.ts`); the tests give a fake.
 */
export interface Community {
  /** The bot's own address. */
  self: string
  /** The members as the app shows them. Empty while the bot is not in yet. */
  members(channel: string): string[]
  /** Called when the members of a channel may have changed. Returns the unsubscribe. */
  onMembersChanged(listener: (channel: string) => void): () => void
  /** Called for each reaction in a channel. Returns the unsubscribe. */
  onReaction(listener: (reaction: { channel: string; author: string; target: string; emoji: string; remove: boolean }) => void): () => void
  rolesOf(channel: string, account: string): string[]
  /** The whole list of roles of `account`, as `Session.assignRoles` takes it. */
  assignRoles(channel: string, account: string, roles: string[]): Promise<void>
}

export const acceptLine = (emoji: string): string => `React with ${emoji} to this message to accept the rules.`

/**
 * The welcome and rules bot.
 *
 * - On start, the members already there count as greeted: no welcome storm.
 * - A new member gets the welcome text, with `{member}` as a mention.
 * - With rules: the bot posts the rules once (it keeps the message id), and a
 *   member who reacts with the accept emoji gets the role. Removing the
 *   reaction does not take the role back: a moderator does that.
 * - Giving a role needs the bot's role to hold `gerircargos` above that role
 *   (role delegation on), or the bot to be an administrator. Without it, the
 *   log says so once, and the bot keeps greeting.
 */
export function startWelcome(ctx: PluginContext<WelcomeEntry>, community: Community): RunningPlugin {
  const channel = ctx.entry.channel
  const settings = ctx.entry.settings
  const room = ctx.entry.rooms[0]
  const inRoom = room === undefined ? {} : { room }
  let noPowerLogged = false
  let queue: Promise<void> = Promise.resolve()
  const inSeries = (step: () => Promise<void>): void => {
    queue = queue.then(step).catch((error: unknown) => ctx.log(`welcome: ${error instanceof Error ? error.message : "failed"}`))
  }

  const checkMembers = async (): Promise<void> => {
    const now = community.members(channel).filter((account) => account !== community.self)
    if (now.length === 0) return
    const known = ctx.state.get<string[]>("known")
    if (known === undefined) {
      ctx.state.set("known", now)
      return
    }
    const before = new Set(known)
    const added = now.filter((account) => !before.has(account))
    // Who left is forgotten: if they come back, they are greeted again.
    ctx.state.set("known", now)
    for (const account of added) {
      const text = settings.welcomeText.includes("{member}") ? settings.welcomeText.split("{member}").join(`@${account}`) : `@${account} ${settings.welcomeText}`
      await ctx.post(text, { mentions: [account], ...inRoom })
    }
  }

  const ensureRules = async (): Promise<void> => {
    if (settings.rulesText.trim() === "" || ctx.state.get<string>("rules") !== undefined) return
    if (community.members(channel).length === 0) return
    const [id] = await ctx.post(`${settings.rulesText.trim()}\n\n${acceptLine(settings.acceptEmoji)}`, inRoom)
    if (id) ctx.state.set("rules", id)
  }

  const onReaction = async (reaction: { author: string; target: string; emoji: string; remove: boolean }): Promise<void> => {
    const role = settings.role
    if (!role || reaction.remove || reaction.author === community.self) return
    if (reaction.target !== ctx.state.get<string>("rules") || reaction.emoji !== settings.acceptEmoji) return
    const current = community.rolesOf(channel, reaction.author)
    if (current.includes(role)) return
    try {
      await community.assignRoles(channel, reaction.author, [...current, role])
    } catch (error) {
      if (!noPowerLogged) ctx.log(`welcome: the bot could not give the role: ${error instanceof Error ? error.message : "unknown"}`)
      noPowerLogged = true
    }
  }

  const offs = [
    community.onMembersChanged((which) => {
      if (which !== channel) return
      inSeries(checkMembers)
      inSeries(ensureRules)
    }),
    community.onReaction((reaction) => {
      if (reaction.channel === channel) inSeries(() => onReaction(reaction))
    }),
  ]
  inSeries(checkMembers)
  inSeries(ensureRules)
  return {
    async stop() {
      for (const off of offs) off()
      await queue
    },
  }
}
