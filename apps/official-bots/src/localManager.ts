import type { DeletionScope, Session, Vault, VaultBackend } from "@enclave/client-core"
import { OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED, OfficialBotEntry, type OfficialBotEntryInput } from "@enclave/protocol"
import { GITHUB_BOT_AVATAR } from "./botAvatars.js"
import type { RunningPlugin } from "./plugin.js"
import { startLocalBots } from "./session.js"
import type { PluginState, StateStore } from "./state.js"

/**
 * "Run on this device": the official bots inside the app.
 *
 * Each installed bot is an Orwell account of its own, made on this device and
 * kept on it:
 *  - its vault (account keys, channel state) is encrypted with a random
 *    password and stored by the host on this device only (`vaultBackend`);
 *  - the password, the bot's configuration and its plugin state are a record
 *    inside the person's own vault (`readRecords`/`writeRecords`), so the
 *    bot's keys are as safe as the person's and never leave the device.
 *
 * The person's own session, online in the same app, seats the bot in its
 * community as soon as the bot account exists (`seat`, 12/2026): no link, no
 * request, no wait for any member. A host without `seat` keeps the old path:
 * the bot redeems an invite link and the person's session lets it in. The bots run while the app is open
 * (`startAll` when it opens, `stopAll` when it closes) and catch up on the next
 * start (see `session.ts`). No Node here: the web page and the desktop main
 * process both run this file.
 */

export interface LocalBotRecord {
  id: string
  entry: OfficialBotEntry
  /** The password of the bot's own vault. Lives only inside the person's encrypted vault. */
  password: string
  address?: string
  /** The bot's profile photo, as the person's own avatar (a data URL, 256 px, 96 KB at most). */
  avatarDataUrl?: string
  createdAt: number
  /** The plugins' state (seen ids, validators, greeted members). */
  state: Record<string, unknown>
  /**
   * A new name or photo not yet sent from the bot's account (1.4.9). The bot's
   * running session sends it once it is in its channel, and keeps the socket
   * open after: a session opened only for this and closed at once marked the
   * profile as sent before the frame left, and members kept the old name.
   */
  profilePending?: true
  /**
   * The person removed the bot, and it has not left its community yet (K-9,
   * 1.4.20): its account is the only one that can ask to leave, so its vault
   * and password stay until it did. It is in no list, and does nothing else.
   */
  removing?: true
}

/** `off`: the person switched the bot off; it stays off across restarts and on every device of the account. */
export type LocalBotStatusKind = "starting" | "waiting" | "running" | "stopped" | "off" | "error"

export interface LocalBotStatus {
  id: string
  bot: OfficialBotEntry["bot"]
  name: string
  channel: string
  status: LocalBotStatusKind
  /** The On/Off switch: false when the person switched the bot off. */
  enabled: boolean
  /** With `error`: the core's message, which the app turns into a coded sentence. */
  error?: string
}

/** What the platform gives: storage on this device, and how to make a vault and a session there. */
export interface LocalBotsHost {
  readRecords(): LocalBotRecord[]
  writeRecords(records: LocalBotRecord[]): Promise<void>
  vaultBackend(id: string): VaultBackend
  deleteVault(id: string): Promise<void>
  newVault(backend: VaultBackend): Vault
  newSession(vault: Vault): Session
  /** The person's server: the bot account is made there. */
  server(): string
  /**
   * The ids of the bots the person switched off, from the account state (an
   * account preference, end-to-end encrypted, on every device of the account),
   * so Off survives a restart and a device change.
   */
  offIds(): string[]
  setOffIds(ids: string[]): Promise<void>
  /**
   * Seat this account in the channel from the person's own session (12/2026).
   * The person's device is online and makes the bot, so the bot is a member at
   * once, like a person invited by address. Optional: without it, the link path.
   */
  seat?(channel: string, address: string): Promise<void>
}

/** What the person can change on a bot later, and set at install. */
export interface LocalBotProfile {
  avatarDataUrl?: string
}

export interface LocalBotsManagerOptions {
  fetch?: typeof fetch
  log?: (line: string) => void
  firstDelayMs?: number
  /** How long a new bot waits for a member to let it in before it says "waiting". */
  admitTimeoutMs?: number
  /** How long `remove` and `removeAll` wait for the bot to leave its community. */
  leaveTimeoutMs?: number
  /** The pause between two tries to leave. */
  leaveRetryMs?: number
}

/** After this many answers of "not a member", the bot is out: somebody removed it, or it was never let in. */
const NOT_A_MEMBER_TRIES = 3

interface Running {
  session: Session | null
  plugins: RunningPlugin | null
  status: LocalBotStatusKind
  error?: string
  /** Bumped by each start and stop: a start that a stop overtook does nothing more. */
  turn: number
}

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let text = ""
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/**
 * The `seat` of a host: the person's own session seats the bot (12/2026). The
 * same right as adding a bot from the Marketplace: `convidar` in that channel.
 */
export function seatFromPerson(person: Pick<Session, "may" | "seat">): (channel: string, address: string) => Promise<void> {
  return async (channel, address) => {
    if (!person.may(channel, "convidar")) throw new Error("you may not add a bot to this community")
    await person.seat(channel, address)
  }
}

/**
 * The photo a bot gets when the person chooses none (F19, 1.4.17): the GitHub
 * bot shows the GitHub logo. A chosen photo always wins.
 */
function defaultAvatarOf(bot: OfficialBotEntry["bot"]): string | undefined {
  return bot === "github" ? GITHUB_BOT_AVATAR : undefined
}

/**
 * What must end well before the person's vault is destroyed, on every host
 * (M-2): the bots of this device leave, then the person leaves. Both throw and
 * keep the account when a community could not be left. Offline, the person's
 * own refusal comes first, so no bot goes from an account that stays. The same
 * for a refusal known beforehand (`checkAccountDeletion`).
 */
export async function leaveBeforeDeletingTheAccount(person: Pick<Session, "connection" | "checkAccountDeletion" | "prepareAccountDeletion">, bots: Pick<LocalBotsManager, "removeAll">, reach: DeletionScope = "device"): Promise<void> {
  if (person.connection !== "online") await person.prepareAccountDeletion(reach)
  else await person.checkAccountDeletion(reach)
  await bots.removeAll()
  await person.prepareAccountDeletion(reach)
}

/** Does the bot's vault hold the channel's group? Held and not open is a failed read, never "out". */
function holdsGroup(vault: Vault | undefined, channel: string): boolean {
  if (!vault?.unlocked) return false
  const { groups, gruposNoArmazem } = vault.contents
  return groups[channel] !== undefined || gruposNoArmazem?.canais[channel] !== undefined
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export class LocalBotsManager {
  readonly #host: LocalBotsHost
  readonly #options: LocalBotsManagerOptions
  readonly #running = new Map<string, Running>()
  /** The vault of each open session: the manager locks it when the session ends (`#close`). */
  readonly #vaults = new WeakMap<Session, Vault>()
  readonly #listeners = new Set<(statuses: LocalBotStatus[]) => void>()
  #saveTimer: ReturnType<typeof setTimeout> | null = null
  #started = false

  constructor(host: LocalBotsHost, options: LocalBotsManagerOptions = {}) {
    this.#host = host
    this.#options = options
  }

  get started(): boolean {
    return this.#started
  }

  statuses(): LocalBotStatus[] {
    return this.#host.readRecords().filter((r) => !r.removing).map((record) => {
      const running = this.#running.get(record.id)
      return {
        id: record.id,
        bot: record.entry.bot,
        name: record.entry.name,
        channel: record.entry.channel,
        status: running?.status ?? (this.#host.offIds().includes(record.id) ? "off" : "stopped"),
        enabled: !this.#host.offIds().includes(record.id),
        ...(running?.error ? { error: running.error } : {}),
      }
    })
  }

  onChange(listener: (statuses: LocalBotStatus[]) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #changed(): void {
    const statuses = this.statuses()
    for (const listener of this.#listeners) listener(statuses)
  }

  #set(id: string, status: LocalBotStatusKind, error?: string): void {
    const running = this.#running.get(id) ?? { session: null, plugins: null, status, turn: 0 }
    running.status = status
    if (error === undefined) delete running.error
    else running.error = error
    this.#running.set(id, running)
    this.#changed()
  }

  /** The app opened (and this tab owns the vault): every installed bot starts. */
  async startAll(): Promise<void> {
    if (this.#started) return
    this.#started = true
    await this.#giveDefaultAvatars()
    const off = new Set(this.#host.offIds())
    const records = this.#host.readRecords()
    // Removed while there was no connection: they leave now, in the background (K-9).
    for (const record of records) if (record.removing) void this.#retire(record, Infinity)
    await Promise.all(records.filter((record) => !record.removing && !off.has(record.id)).map((record) => this.#start(record)))
    this.#changed()
  }

  /**
   * Bots installed before their default photo existed (F19, 1.4.17: the GitHub
   * bot's logo) and with no photo of their own get it once: the record keeps
   * it, and the bot sends its profile on its next start (`profilePending`). An
   * Off bot sends it when it is on again. A bot with a photo is not touched.
   */
  async #giveDefaultAvatars(): Promise<void> {
    const records = this.#host.readRecords()
    let given = false
    for (const record of records) {
      const avatar = record.avatarDataUrl ? undefined : defaultAvatarOf(record.entry.bot)
      if (!avatar) continue
      record.avatarDataUrl = avatar
      record.profilePending = true
      given = true
    }
    if (given) await this.#host.writeRecords(records)
  }

  /**
   * What the edit form needs: the configuration and the chosen photo. The
   * bot's default photo (the GitHub logo) is not a chosen one: the form shows
   * it as the default, with no "Remove".
   */
  details(id: string): { entry: OfficialBotEntry; avatarDataUrl?: string } | null {
    const record = this.#find(id)
    if (!record) return null
    const chosen = record.avatarDataUrl && record.avatarDataUrl !== defaultAvatarOf(record.entry.bot) ? record.avatarDataUrl : undefined
    return { entry: record.entry, ...(chosen ? { avatarDataUrl: chosen } : {}) }
  }

  /** The On/Off switch. Off stops the bot and keeps it off; On starts it (when the app runs bots). */
  async setEnabled(id: string, on: boolean): Promise<void> {
    if (!this.#find(id)) return
    const off = new Set(this.#host.offIds())
    if (on) off.delete(id)
    else off.add(id)
    await this.#host.setOffIds([...off])
    if (!on) {
      await this.#stop(id, "off")
      this.#changed()
      return
    }
    const record = this.#find(id)
    if (record && this.#started) await this.#start(record)
    else this.#changed()
  }

  /**
   * Edit: the name, the photo and the settings. The channel stays: a bot moves
   * to another community by remove and add. The rooms are where it posts in its
   * channel; a text room needs no join of its own, so a new room is only a new
   * target. The profile goes out from the bot's own account.
   */
  async update(id: string, input: OfficialBotEntryInput, profile: LocalBotProfile = {}): Promise<void> {
    const record = this.#find(id)
    if (!record) throw new Error("that bot is not on this device")
    const entry = OfficialBotEntry.parse({ ...input, runtime: "local" })
    if (entry.channel !== record.entry.channel) throw new Error("a bot stays in its channel")
    const wasRunning = this.#running.get(id)
    await this.#stop(id, "starting")
    record.entry = entry
    // No photo chosen: the bot's default one, if it has one (the GitHub logo).
    const avatar = profile.avatarDataUrl ?? defaultAvatarOf(entry.bot)
    if (avatar === undefined) delete record.avatarDataUrl
    else record.avatarDataUrl = avatar
    // The new name and photo go out from the bot's own running session (`#run`); an Off bot sends them when it is on again.
    record.profilePending = true
    await this.#host.writeRecords(this.#host.readRecords())
    const on = !this.#host.offIds().includes(id)
    if (on && (this.#started || wasRunning)) await this.#start(record)
    else this.#set(id, on ? "stopped" : "off")
  }

  async #open(record: LocalBotRecord): Promise<Session> {
    const vault = this.#host.newVault(this.#host.vaultBackend(record.id))
    await vault.unlock(record.password)
    const session = this.#host.newSession(vault)
    this.#vaults.set(session, vault)
    session.loadIdentity()
    return session
  }

  /** Connected within `limitMs`? */
  #online(session: Session, limitMs: number): Promise<boolean> {
    if (session.connection === "online") return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
      const done = (online: boolean): void => {
        clearTimeout(timer)
        off()
        resolve(online)
      }
      const timer = setTimeout(() => done(false), limitMs)
      const off = session.on("connection", ({ state }) => {
        if (state === "online") done(true)
      })
      // Already connecting: a second connect would replace the first.
      if (session.connection === "offline") void session.connect().catch(() => {})
    })
  }

  /** The installed bot with this id. A bot on its way out is not one. */
  #find(id: string): LocalBotRecord | undefined {
    return this.#host.readRecords().find((r) => r.id === id && !r.removing)
  }

  /** The app closes, locks, or this tab lost the vault: every bot stops, and its state is written. */
  async stopAll(): Promise<void> {
    this.#started = false
    await Promise.all([...this.#running.keys()].map((id) => this.#stop(id, "stopped")))
    await this.#flush()
  }

  /**
   * Makes the bot account, seats it in the channel from the person's session
   * (or, on a host without `seat`, joins with the invite), saves the record and
   * starts the bot.
   */
  async install(input: OfficialBotEntryInput, invite: string, profile: LocalBotProfile = {}): Promise<string> {
    const entry = OfficialBotEntry.parse({ ...input, runtime: "local" })
    // No photo chosen: the bot's default one, if it has one (the GitHub logo).
    const avatarDataUrl = profile.avatarDataUrl ?? defaultAvatarOf(entry.bot)
    const id = crypto.randomUUID()
    const password = randomPassword()
    const vault = this.#host.newVault(this.#host.vaultBackend(id))
    await vault.create(password)
    const session = this.#host.newSession(vault)
    this.#vaults.set(session, vault)
    let record: LocalBotRecord | null = null
    try {
      const identity = await session.createIdentity(this.#host.server())
      session.definirConviteDeComunidade(invite)
      await session.connect()
      // Before the invite is redeemed: the public community has no bots.
      if (entry.channel === session.commonRoom) throw new Error(OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED)
      await session.updateProfile({ displayName: entry.name, donations: [], ...(avatarDataUrl ? { avatarDataUrl } : {}) })
      record = {
        id,
        entry,
        password,
        address: identity.address,
        ...(avatarDataUrl ? { avatarDataUrl } : {}),
        createdAt: Date.now(),
        state: {},
      }
      // The person's device seats the bot now. The bot's key packages went up with its connect.
      if (this.#host.seat) await this.#host.seat(entry.channel, identity.address)
      else await session.redeemInvite(invite)
      await session.flush()
      await this.#host.writeRecords([...this.#host.readRecords(), record])
      this.#running.set(id, { session, plugins: null, status: "starting", turn: 0 })
      this.#changed()
      void this.#run(record, session, 0)
      return id
    } catch (error) {
      // From the seat on, the bot may already be a member: it leaves, like a removed bot (K-9).
      if (record && (await this.#giveUp(record, session))) throw error
      session.disconnect()
      await this.#host.deleteVault(id).catch(() => {})
      throw error
    }
  }

  /** An install that failed after the bot could be a member. True when its record is kept until it leaves. */
  async #giveUp(record: LocalBotRecord, session: Session): Promise<boolean> {
    record.removing = true
    try {
      await this.#host.writeRecords([...this.#host.readRecords().filter((r) => r.id !== record.id), record])
    } catch {
      return false
    }
    this.#running.set(record.id, { session, plugins: null, status: "stopped", turn: 0 })
    void this.#retire(record, Infinity)
    return true
  }

  /**
   * Stops the bot, leaves its channel, and deletes its vault and state from
   * this device. Without a connection the bot goes from the list at once, and
   * leaves when the connection returns, now or after a restart (K-9).
   */
  async remove(id: string): Promise<void> {
    const record = this.#find(id)
    if (!record) return
    // Written before anything else: an app that closes half way finishes at the next start.
    record.removing = true
    await this.#host.writeRecords(this.#host.readRecords())
    if (this.#host.offIds().includes(id)) await this.#host.setOffIds(this.#host.offIds().filter((x) => x !== id)).catch(() => {})
    this.#changed()
    if (!(await this.#retire(record, this.#limit))) void this.#retire(record, Infinity)
  }

  /**
   * The account goes from this device (M-2): every bot leaves its community and
   * its vault goes, then the bots stop. Until 1.4.19 the desktop app deleted the
   * account and left its bots connected and posting, with no list to stop them.
   *
   * It must run while the person's vault is open: the passwords of the bots are
   * there. Throws, like `prepareAccountDeletion`, when a bot could not leave:
   * the account stays, and so does that bot's record. A bot that already
   * failed once does not hold the account a second time.
   */
  async removeAll(): Promise<void> {
    const records = this.#host.readRecords()
    const tried = new Set(records.filter((r) => r.removing).map((r) => r.id))
    if (records.length > 0) {
      for (const record of records) record.removing = true
      await this.#host.writeRecords(records)
      this.#changed()
    }
    const left = await Promise.all(records.map(async (record) => ({ record, out: await this.#retire(record, this.#limit) })))
    const stuck = left.filter(({ out }) => !out).map(({ record }) => record)
    const holding = stuck.filter((record) => !tried.has(record.id))
    if (holding.length > 0) {
      for (const record of stuck) void this.#retire(record, Infinity)
      throw new Error("could not leave every channel, account kept", { cause: { canais: holding.length } })
    }
    await this.stopAll()
    for (const record of stuck) await this.#forget(record)
    this.#running.clear()
  }

  get #limit(): number {
    return this.#options.leaveTimeoutMs ?? 15_000
  }

  /** One bot out of its community and off this device, within `limitMs`. False when it is still a member. */
  async #retire(record: LocalBotRecord, limitMs: number): Promise<boolean> {
    const running = this.#running.get(record.id) ?? { session: null, plugins: null, status: "stopped" as const, turn: 0 }
    this.#running.set(record.id, running)
    const turn = ++running.turn
    const alive = (): boolean => this.#running.get(record.id)?.turn === turn
    await running.plugins?.stop().catch(() => {})
    running.plugins = null
    // Leave from the bot's own account: the running session, or one opened for this (an Off bot).
    try {
      running.session ??= await this.#open(record)
    } catch (error) {
      this.#log(`leave failed: ${messageOf(error)}`)
      // Any other failure may pass (a read that failed): the next start tries again.
      if (messageOf(error) !== "no vault to open") return false
      // Without its vault nobody can ask in its name: the record has nothing left to do.
      if (alive()) await this.#forget(record)
      return true
    }
    if (!alive()) return false
    if (!(await this.#leave(record, running.session, limitMs, alive))) return false
    await this.#forget(record)
    return true
  }

  async #leave(record: LocalBotRecord, session: Session, limitMs: number, alive: () => boolean): Promise<boolean> {
    const until = Date.now() + limitMs
    let notAMember = 0
    while (alive()) {
      if (await this.#online(session, Math.min(this.#limit, Math.max(0, until - Date.now())))) {
        if (!alive()) return false
        try {
          await session.leaveChannel(record.entry.channel)
          return true
        } catch (error) {
          if (messageOf(error) === "not a member of this channel" && !holdsGroup(this.#vaults.get(session), record.entry.channel) && ++notAMember >= NOT_A_MEMBER_TRIES) return true
          this.#log(`leave failed: ${messageOf(error)}`)
        }
      }
      const pause = this.#options.leaveRetryMs ?? 3_000
      if (Date.now() + pause >= until) return false
      await new Promise((resolve) => setTimeout(resolve, pause))
    }
    return false
  }

  /**
   * The bot's session ends, and its vault locks, in the order of "Sign out". A
   * vault left open still wrote late: over the vault the next start had already
   * read (the bot came back with an old group state), or after it was deleted.
   */
  async #close(session: Session | null): Promise<void> {
    if (!session) return
    session.disconnect()
    await session.flush().catch(() => {})
    session.reset()
    this.#vaults.get(session)?.lock()
  }

  /** The bot's session ends, and its vault and its record go. */
  async #forget(record: LocalBotRecord): Promise<void> {
    const session = this.#running.get(record.id)?.session ?? null
    this.#running.delete(record.id)
    await this.#close(session)
    await this.#host.deleteVault(record.id)
    await this.#host.writeRecords(this.#host.readRecords().filter((r) => r.id !== record.id))
    this.#changed()
  }

  async #start(record: LocalBotRecord): Promise<void> {
    const turn = (this.#running.get(record.id)?.turn ?? 0) + 1
    this.#running.set(record.id, { session: null, plugins: null, status: "starting", turn })
    this.#changed()
    try {
      const session = await this.#open(record)
      const running = this.#running.get(record.id)
      if (!running || running.turn !== turn) return
      running.session = session
      void session.connect().catch((error: unknown) => this.#log(`connect failed: ${messageOf(error)}`))
      await this.#run(record, session, turn)
    } catch (error) {
      this.#set(record.id, "error", messageOf(error))
    }
  }

  /** Waits until the bot is in its channel, then starts its plugins. */
  async #run(record: LocalBotRecord, session: Session, turn: number): Promise<void> {
    const inChannel = (): boolean => session.channels.includes(record.entry.channel) && session.spaceMeta(record.entry.channel) !== null
    if (!inChannel()) {
      const admitted = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), this.#options.admitTimeoutMs ?? 30_000)
        const check = (): void => {
          if (!inChannel()) return
          clearTimeout(timer)
          off()
          offEpoch()
          resolve(true)
        }
        const off = session.on("channels", check)
        const offEpoch = session.on("epoch", check)
        check()
      })
      if (this.#running.get(record.id)?.turn !== turn) return
      if (!admitted) {
        // Not let in yet: it keeps waiting in the background, and starts when it is.
        this.#set(record.id, "waiting")
        const off = session.on("epoch", () => {
          if (!inChannel()) return
          off()
          if (this.#running.get(record.id)?.turn === turn) void this.#run(record, session, turn)
        })
        return
      }
    }
    const running = this.#running.get(record.id)
    if (!running || running.turn !== turn) return
    const stored = this.#host.readRecords().find((r) => r.id === record.id)
    if (stored?.profilePending) {
      try {
        await session.updateProfile({ displayName: stored.entry.name, donations: [], ...(stored.avatarDataUrl ? { avatarDataUrl: stored.avatarDataUrl } : {}) })
        await session.publicarPerfilPendente()
        delete stored.profilePending
        await this.#host.writeRecords(this.#host.readRecords())
      } catch (error) {
        this.#log(`profile not sent yet: ${messageOf(error)}`)
      }
      if (this.#running.get(record.id)?.turn !== turn) return
    }
    if (record.entry.channel === session.commonRoom) {
      this.#set(record.id, "error", OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED)
      return
    }
    try {
      running.plugins = startLocalBots({
        session,
        self: record.address ?? "",
        file: { version: 1, bots: [record.entry] },
        store: this.#store(record.id),
        ...(this.#options.fetch ? { fetch: this.#options.fetch } : {}),
        ...(this.#options.firstDelayMs === undefined ? {} : { firstDelayMs: this.#options.firstDelayMs }),
        log: (line) => this.#log(line),
      })
      this.#set(record.id, "running")
    } catch (error) {
      this.#set(record.id, "error", messageOf(error))
    }
  }

  async #stop(id: string, status: LocalBotStatusKind): Promise<void> {
    const running = this.#running.get(id)
    if (!running) {
      if (status === "off") this.#set(id, "off")
      return
    }
    running.turn++
    await running.plugins?.stop().catch(() => {})
    running.plugins = null
    const session = running.session
    running.session = null
    await this.#close(session)
    this.#set(id, status)
  }

  /** The plugins' state, kept in the bot's record in the person's vault, written at most once per second. */
  #store(id: string): StateStore {
    const record = (): LocalBotRecord | undefined => this.#host.readRecords().find((r) => r.id === id)
    return {
      scope: (prefix): PluginState => ({
        get: <T>(key: string) => record()?.state[`${prefix}/${key}`] as T | undefined,
        set: (key, value) => {
          const found = record()
          if (!found) return
          found.state = { ...found.state, [`${prefix}/${key}`]: value }
          this.#saveTimer ??= setTimeout(() => void this.#flush(), 1000)
        },
      }),
      flushNow: () => void this.#flush(),
    }
  }

  async #flush(): Promise<void> {
    if (this.#saveTimer !== null) clearTimeout(this.#saveTimer)
    this.#saveTimer = null
    const records = this.#host.readRecords()
    if (records.length === 0) return
    await this.#host.writeRecords(records).catch((error) => this.#log(`state write failed: ${messageOf(error)}`))
  }

  #log(line: string): void {
    ;(this.#options.log ?? ((l: string) => console.log(`official bots: ${l}`)))(line)
  }
}
