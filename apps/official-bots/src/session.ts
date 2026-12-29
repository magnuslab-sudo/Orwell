import type { Session } from "@enclave/client-core"
import { OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED, type OfficialBotsFile } from "@enclave/protocol"
import type { PedidoDePublicacao } from "@enclave/bot"
import type { StateStore } from "./state.js"
import type { RunningPlugin } from "./plugin.js"
import { startHost } from "./runner.js"
import type { Community } from "./welcome.js"

/**
 * The bots on a plain client `Session`: no Node, no HTTP port, no file.
 *
 * This is the runtime of "Run on this device". The same plugins as the hosted
 * process; what changes is only where the posts go (the session given here)
 * and where the state lives (the store given here). It runs while the app is
 * open; on the next start each source reads again from its saved state, so
 * RSS and GitHub post what came out while the app was closed (at most
 * `maxItemsPerRead`, the rest counted in one line). The welcome bot compares
 * the members with the ones it saved, so a member who joined while the app was
 * closed is greeted on the next start. A GitHub webhook cannot reach an app:
 * that mode needs the hosted runtime.
 */

/** The welcome bot's view of the session: members, reactions, roles. Nothing else. */
export function communityFromSession(session: Session, self: string): Community {
  return {
    self,
    members: (channel) => (session.channels.includes(channel) ? session.membrosVisiveis(channel).map(String) : []),
    onMembersChanged: (listener) => {
      const offs = [
        session.on("members", ({ channel }) => listener(channel)),
        session.on("epoch", ({ channel }) => listener(channel)),
        session.on("connection", ({ state }) => {
          if (state === "online") for (const channel of session.channels) listener(channel)
        }),
      ]
      return () => offs.forEach((off) => off())
    },
    onReaction: (listener) =>
      session.on("message", (message) => {
        const payload = message.payload
        if (payload.t !== "reaction") return
        listener({ channel: message.channel, author: String(message.sender), target: payload.target, emoji: payload.emoji, remove: payload.remove })
      }),
    rolesOf: (channel, account) => session.rolesFor(channel, account),
    assignRoles: (channel, account, roles) => session.assignRoles(channel, account, roles),
    deleteOwn: (channel, id) => session.deleteMessage(channel, id),
  }
}

/** Waits until the session is online. */
function online(session: Session): Promise<void> {
  if (session.connection === "online") return Promise.resolve()
  return new Promise((resolve) => {
    const off = session.on("connection", ({ state }) => {
      if (state !== "online") return
      off()
      resolve()
    })
  })
}

/**
 * Posts through the session, one at a time and in order. Offline, a post
 * waits for the connection; a send that fails is not sent again (it may have
 * gone), and the error reaches the plugin, which logs it.
 */
export function outletFromSession(session: Session): { publicar(request: PedidoDePublicacao): Promise<{ id: string }> } {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    publicar(request) {
      const id = crypto.randomUUID()
      const sent = tail.then(async () => {
        if (request.channel === session.commonRoom) throw new Error(OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED)
        await online(session)
        await session.send(request.channel, {
          t: "message",
          id,
          sentAt: Date.now(),
          body: request.text,
          attachments: [],
          mentions: request.mentions ?? [],
          links: [],
          ...(request.room === undefined ? {} : { room: request.room }),
        })
        return { id }
      })
      tail = sent.catch(() => {})
      return sent
    },
  }
}

export interface LocalBotsOptions {
  session: Session
  /** The address of the account the bots post as. */
  self: string
  file: OfficialBotsFile
  store: StateStore
  log?: (line: string) => void
  fetch?: typeof fetch
  firstDelayMs?: number
}

export function startLocalBots(options: LocalBotsOptions): RunningPlugin {
  return startHost({
    file: options.file,
    outlet: outletFromSession(options.session),
    store: options.store,
    community: communityFromSession(options.session, options.self),
    ...(options.log ? { log: options.log } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.firstDelayMs === undefined ? {} : { firstDelayMs: options.firstDelayMs }),
  })
}
