import { z } from "zod"

/**
 * The official bots: the catalogue, the permissions manifest of each bot, and
 * the configuration file the app writes and the bot host reads.
 *
 * This is a contract between two programs that never talk to each other
 * directly: the app (the Marketplace screen) writes the file, and the bot host
 * (`apps/official-bots`) reads it. The server sees neither. So the shape lives
 * here, next to the other shapes both sides must agree on.
 *
 * The manifest is data, not text. Each entry is a key that the app turns into
 * a sentence in the person's language. The same keys are what a future
 * marketplace shows before an install, and what a reviewer checks against the
 * code: a bot that reads or sends something its manifest does not list is a bug.
 *
 * See docs/bots/OFFICIAL-BOTS.md.
 */

export const OFFICIAL_BOT_IDS = ["rss", "github", "uptime", "welcome"] as const
export type OfficialBotId = (typeof OFFICIAL_BOT_IDS)[number]

/** What a bot reads inside the community (end-to-end encrypted content it can see as a member). */
export const MANIFEST_READS = ["nothing", "member-joins", "reactions-on-own-message"] as const
/** What a bot sends into the community. */
export const MANIFEST_SENDS = ["messages", "mentions", "role-assignments"] as const
/** What a bot fetches outside Orwell, from the computer that runs it. */
export const MANIFEST_NETWORK = ["feed-urls", "github-api", "github-webhooks", "checked-urls"] as const

export type ManifestRead = (typeof MANIFEST_READS)[number]
export type ManifestSend = (typeof MANIFEST_SENDS)[number]
export type ManifestNetwork = (typeof MANIFEST_NETWORK)[number]

export interface OfficialBotManifest {
  id: OfficialBotId
  /** The manifest's own version: grows when the lists change. */
  version: number
  reads: readonly ManifestRead[]
  sends: readonly ManifestSend[]
  network: readonly ManifestNetwork[]
  /** Powers the bot's role needs in the community, by the names of `POWERS`. Writing is implied. */
  powers: readonly string[]
  /** The most messages the bot sends per minute into one community. */
  maxSendsPerMinute: number
}

export const OFFICIAL_BOT_MANIFESTS: Readonly<Record<OfficialBotId, OfficialBotManifest>> = {
  rss: { id: "rss", version: 1, reads: ["nothing"], sends: ["messages"], network: ["feed-urls"], powers: [], maxSendsPerMinute: 20 },
  github: { id: "github", version: 1, reads: ["nothing"], sends: ["messages"], network: ["github-api", "github-webhooks"], powers: [], maxSendsPerMinute: 20 },
  uptime: { id: "uptime", version: 1, reads: ["nothing"], sends: ["messages"], network: ["checked-urls"], powers: [], maxSendsPerMinute: 20 },
  welcome: {
    id: "welcome",
    version: 1,
    reads: ["member-joins", "reactions-on-own-message"],
    sends: ["messages", "mentions", "role-assignments"],
    network: [],
    powers: ["gerircargos"],
    maxSendsPerMinute: 20,
  },
}

/**
 * The public room's cap is 30 sends per minute per account. A bot stays well
 * under it in every room, so a person who writes there at the same time is
 * never the one who gets refused.
 */
export const OFFICIAL_BOT_SENDS_PER_MINUTE = 20

/**
 * The public Orwell community (the server's common room) has no MLS group:
 * the server carries its log. A bot runs only in MLS communities, never there
 * (1.4.8). The app hides it, the device manager refuses to install there, and
 * the outlet refuses to post there.
 */
export const OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED = "a bot does not run in the public community"

/**
 * In a browser, a bot that reads the web cannot run (1.4.8): the page's
 * Content-Security-Policy lets it connect only to its own server
 * (`connect-src 'self'`), and most sites send no CORS headers. Such bots
 * (a non-empty `network` in the manifest) run in the desktop app, whose bots
 * live in the main process.
 */
export const OFFICIAL_BOT_NEEDS_DESKTOP = "this bot needs the desktop app"

/** Whether this bot connects outside Orwell (its manifest's `network`). */
export function officialBotReadsTheWeb(bot: OfficialBotId): boolean {
  return OFFICIAL_BOT_MANIFESTS[bot].network.length > 0
}

export const OFFICIAL_BOT_RUNTIMES = ["local", "hosted"] as const
export type OfficialBotRuntime = (typeof OFFICIAL_BOT_RUNTIMES)[number]

const HttpUrl = z
  .string()
  .max(2048)
  .refine((valor) => {
    try {
      const url = new URL(valor)
      return (url.protocol === "https:" || url.protocol === "http:") && url.username === "" && url.password === ""
    } catch {
      return false
    }
  }, "must be an http or https URL without a user name or password")

/** `owner/name`, as GitHub writes it. */
export const GITHUB_REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/

/**
 * How the RSS bot writes one new item: "<feed title>: <item title>" and the
 * link on the next line. Here, so the app's preview and the bot say the same.
 */
export function officialFeedItemText(feedTitle: string, itemTitle: string, link: string): string {
  const head = feedTitle ? `${feedTitle}: ${itemTitle}` : itemTitle
  return link ? `${head}\n${link}` : head
}

export const GITHUB_EVENTS = ["releases", "issues", "pulls"] as const
export type GithubEvent = (typeof GITHUB_EVENTS)[number]

export const RssSettings = z.object({
  feeds: z
    .array(
      z.object({
        url: HttpUrl,
        /** Minutes between two reads of this feed. */
        intervalMinutes: z.number().int().min(5).max(1440).default(15),
      }),
    )
    .min(1)
    .max(20),
  /** The most new items posted from one read. The rest are counted in one line. */
  maxItemsPerRead: z.number().int().min(1).max(10).default(5),
})

export const GithubSettings = z.object({
  mode: z.enum(["poll", "webhook"]).default("poll"),
  repos: z
    .array(
      z.object({
        repo: z.string().regex(GITHUB_REPO),
        events: z.array(z.enum(GITHUB_EVENTS)).min(1).max(GITHUB_EVENTS.length),
      }),
    )
    .min(1)
    .max(10),
  /** Poll mode: minutes between two reads of one repository. */
  intervalMinutes: z.number().int().min(5).max(1440).default(15),
  /** Webhook mode: the shared secret GitHub signs with (`X-Hub-Signature-256`). */
  webhookSecret: z.string().min(16).max(256).optional(),
  /** Webhook mode: the local port. */
  webhookPort: z.number().int().min(1).max(65535).default(8791),
})

export const UptimeSettings = z.object({
  checks: z
    .array(
      z.object({
        name: z.string().min(1).max(64),
        url: HttpUrl,
        intervalSeconds: z.number().int().min(30).max(3600).default(60),
        timeoutMs: z.number().int().min(1000).max(30_000).default(10_000),
        /** Failed checks in a row before the bot says "down". */
        failuresBeforeDown: z.number().int().min(1).max(10).default(3),
        /** Good checks in a row before the bot says "up". */
        successesBeforeUp: z.number().int().min(1).max(10).default(1),
      }),
    )
    .min(1)
    .max(20),
})

export const WelcomeSettings = z.object({
  /** `{member}` becomes a mention of the person who joined. */
  welcomeText: z.string().min(1).max(2000),
  /** Empty: no rules step, and no role. */
  rulesText: z.string().max(4000).default(""),
  /** The room id for the rules (1.4.21). Absent: the room of the welcome. */
  rulesRoom: z.string().min(1).max(64).optional(),
  /** The emoji a member reacts with to accept the rules. */
  acceptEmoji: z.string().min(1).max(32).default("✅"),
  /** The role id given after the member accepts the rules. */
  role: z.string().min(1).max(32).optional(),
})

const Target = {
  /** The community address (`!…:server`). */
  channel: z.string().min(1).max(255),
  /** Room ids. Empty: the community's default room. */
  rooms: z.array(z.string().min(1).max(64)).max(10).default([]),
  /** The name the bot account shows. */
  name: z.string().min(1).max(64),
  /**
   * Where the bot runs: on the installer's device (while the app is open), or
   * on Orwell's bot host (a paid service, not open yet). The plugins are the
   * same; the field tells the runtime and the reader of the file.
   */
  runtime: z.enum(OFFICIAL_BOT_RUNTIMES).default("local"),
}

export const OfficialBotEntry = z.discriminatedUnion("bot", [
  z.object({ bot: z.literal("rss"), ...Target, settings: RssSettings }),
  z.object({ bot: z.literal("github"), ...Target, settings: GithubSettings }),
  z.object({ bot: z.literal("uptime"), ...Target, settings: UptimeSettings }),
  z.object({ bot: z.literal("welcome"), ...Target, settings: WelcomeSettings }),
])
export type OfficialBotEntry = z.infer<typeof OfficialBotEntry>
export type OfficialBotEntryInput = z.input<typeof OfficialBotEntry>

/** The file: one or more bots for one bot account. */
export const OfficialBotsFile = z.object({
  version: z.literal(1),
  bots: z.array(OfficialBotEntry).min(1).max(20),
})
export type OfficialBotsFile = z.infer<typeof OfficialBotsFile>

/**
 * Extra rules zod cannot say on one field: a webhook needs its secret, and the
 * welcome bot's role needs rules to accept. Returns the first problem as a
 * field path, or null.
 */
export function officialBotEntryProblem(entry: OfficialBotEntry): string | null {
  if (entry.bot === "github" && entry.settings.mode === "webhook" && !entry.settings.webhookSecret) return "settings.webhookSecret"
  if (entry.bot === "welcome" && entry.settings.role !== undefined && entry.settings.rulesText.trim() === "") return "settings.rulesText"
  return null
}

/** Reads and checks a configuration file's text. Throws with the field path. */
export function parseOfficialBotsFile(text: string): OfficialBotsFile {
  const parsed = OfficialBotsFile.safeParse(JSON.parse(text))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(`invalid bot configuration at ${issue?.path.join(".") || "root"}: ${issue?.message ?? "unknown"}`)
  }
  for (const [index, entry] of parsed.data.bots.entries()) {
    const problem = officialBotEntryProblem(entry)
    if (problem) throw new Error(`invalid bot configuration at bots.${index}.${problem}`)
  }
  return parsed.data
}
