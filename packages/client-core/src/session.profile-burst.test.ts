import { randomBytes } from "node:crypto"
import { addMembers, createChannel, decodeKeyPackage, memberLeaves, removeMembers, type GroupSession } from "@enclave/crypto"
import { fromBase64, generateIdentity, parseServerName, toBase64, type UserAddress } from "@enclave/protocol"
import { moradaNova } from "../testes/moradas.js"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ArmazemEmMemoria } from "./armazem/emMemoria.js"
import { Session } from "./session.js"
import { Vault, type VaultBackend, type VaultContents } from "./vault.js"

/**
 * The profile burst (Release 1, P1 to P5).
 *
 * Server evidence: one account with 112 channels and 4 devices sent a profile of
 * about 85.7 KB to about 95 channels inside one minute, many times a day. Each one
 * is an MLS encryption and a whole-vault write on the sending device, and 7.5 MB up.
 *
 * A fake server here, not the real one: 112 channels against the real server cross
 * its per-account caps on subscriptions and new rooms, and what these tests measure
 * is the sending device's own bookkeeping. The fake answers the handshake, gives
 * empty history pages and echoes every channel send with a fresh `seq`.
 */

class MemoryBackend implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly supportsOsProtection = false
  constructor(bytes: Uint8Array | null = null) {
    this.bytes = bytes
  }
  async read(): Promise<Uint8Array | null> {
    return this.bytes
  }
  async write(bytes: Uint8Array): Promise<void> {
    this.bytes = bytes
  }
  async clear(): Promise<void> {
    this.bytes = null
  }
}

interface Frame {
  t: string
  [key: string]: unknown
}

class FakeSocket {
  static all: FakeSocket[] = []
  static seq = 1_000

  readyState = 0
  readonly sent: Frame[] = []
  readonly #listeners = new Map<string, ((event: unknown) => void)[]>()

  constructor(readonly url: string) {
    FakeSocket.all.push(this)
    setTimeout(() => {
      this.readyState = 1
      this.fire("open", {})
    }, 0)
  }

  addEventListener(kind: string, handler: (event: unknown) => void, options?: { once?: boolean }): void {
    const wrapped = options?.once
      ? (event: unknown): void => {
          this.removeEventListener(kind, wrapped)
          handler(event)
        }
      : handler
    this.#listeners.set(kind, [...(this.#listeners.get(kind) ?? []), wrapped])
  }

  removeEventListener(kind: string, handler: (event: unknown) => void): void {
    this.#listeners.set(kind, (this.#listeners.get(kind) ?? []).filter((item) => item !== handler))
  }

  send(raw: string): void {
    if (this.readyState !== 1) throw new Error("socket not open")
    const frame = JSON.parse(raw) as Frame
    this.sent.push(frame)
    if (frame.t === "hello") this.answer({ t: "hello.ok", version: 1, capabilities: [] })
    else if (frame.t === "auth.begin") this.answer({ t: "auth.challenge", nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" })
    else if (frame.t === "auth.finish") this.answer({ t: "auth.ok", address: "@x:localhost:8448" })
    else if (frame.t === "channel.backfill") this.answer({ t: "channel.backfill.page", channel: frame.channel, more: false, events: [] })
    else if (frame.t === "channel.send") {
      this.answer({
        t: "channel.event",
        channel: frame.channel,
        seq: FakeSocket.seq++,
        kind: frame.kind,
        ciphertext: frame.ciphertext,
        receivedAtMinute: 0,
        ...(frame.ref !== undefined ? { ref: frame.ref } : {}),
      })
    }
  }

  answer(frame: unknown): void {
    setTimeout(() => this.fire("message", { data: JSON.stringify(frame) }), 0)
  }

  close(): void {
    this.readyState = 3
    this.fire("close", {})
  }

  fire(kind: string, event: unknown): void {
    for (const handler of [...(this.#listeners.get(kind) ?? [])]) handler(event)
  }
}

async function settle(times = 60): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

async function until(predicate: () => boolean, label: string, deadlineMs = 30_000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > deadlineMs) throw new Error(`timed out waiting for: ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** About the size of the portrait in the evidence: the profile frame on the wire comes out near 86 KB. */
const PORTRAIT_BYTES = 48_000
const portrait = (): string => `data:image/png;base64,${Buffer.from(randomBytes(PORTRAIT_BYTES)).toString("base64")}`

let open: Session[] = []

/** Counts every profile this session hands to `send`, by channel. */
function countProfiles(session: Session): { channels: string[] } {
  const seen = { channels: [] as string[] }
  const send = session.send.bind(session)
  session.send = async (channel, payload, options) => {
    if (payload.t === "profile" && channel !== session.canalDaConta) seen.channels.push(channel)
    return send(channel, payload, options)
  }
  return seen
}

/** A connected account with `count` rooms, a name and a portrait, every profile already out. */
interface Device {
  session: Session
  vault: Vault
  backend: MemoryBackend
  /** The media store on disk: the portrait lives here and survives a restart. */
  store: ArmazemEmMemoria
}

async function accountWithRooms(count: number): Promise<Device & { rooms: string[] }> {
  const backend = new MemoryBackend()
  const vault = new Vault(backend)
  await vault.create("passphrase")
  const store = new ArmazemEmMemoria()
  const session = new Session(vault, { armazem: store })
  open.push(session)
  await session.createIdentity("localhost:8448")
  await session.connect()
  await settle()
  await session.updateProfile({ displayName: "Ana", donations: [], avatarDataUrl: portrait() })
  await session.publicarPerfilPendente()
  const rooms: string[] = []
  for (let i = 0; i < count; i++) {
    const room = moradaNova()
    await session.createSpaceChannel(room).catch(() => {})
    rooms.push(room)
  }
  const version = session.profile.updatedAt
  await until(() => rooms.every((room) => vault.contents.publishedProfileAt[room] === version), "the profile out in every room", 120_000)
  // A device that has lived a while: the one-off repair round is behind it.
  session.disconnect()
  await session.connect()
  await until(() => vault.contents.profileRepairRound !== undefined, "the repair round recorded", 120_000)
  await session.flush()
  await session.drenarArmazem()
  return { session, vault, backend, store, rooms }
}

/** The same device started again from `bytes`: what the disk held at that moment. */
async function restart(bytes: Uint8Array, store: ArmazemEmMemoria): Promise<Device> {
  const backend = new MemoryBackend(bytes.slice())
  const vault = new Vault(backend)
  await vault.unlock("passphrase")
  const session = new Session(vault, { armazem: store })
  open.push(session)
  await vault.armazemPronto()
  session.loadIdentity()
  return { session, vault, backend, store }
}

/** The budget queue as the vault holds it now (a plain read: a `delete` above does not narrow it). */
const queueOf = (vault: Vault): VaultContents["profileSendQueue"] => vault.contents.profileSendQueue

const BUDGET = { perWindow: Session.PROFILE_BUDGET_PER_WINDOW, windowMs: Session.PROFILE_BUDGET_WINDOW_MS }

beforeEach(() => {
  // The set-up of every test sends many profiles at once; a test of the budget puts it back.
  Session.PROFILE_BUDGET_PER_WINDOW = 10_000
  FakeSocket.all = []
  open = []
  ;(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket
})

afterEach(() => {
  Session.PROFILE_BUDGET_PER_WINDOW = BUDGET.perWindow
  Session.PROFILE_BUDGET_WINDOW_MS = BUDGET.windowMs
  for (const session of open) session.disconnect()
  open = []
  delete (globalThis as unknown as { WebSocket?: unknown }).WebSocket
})

describe("P1: the published mark is written with the send", () => {
  it("112 rooms, an edit goes out, the process dies before any timer: the next start sends no profile", async () => {
    const { session, backend, store, rooms } = await accountWithRooms(112)
    await session.updateProfile({ ...session.profile, statusText: "new" })
    await session.publicarPerfilPendente()
    const version = session.profile.updatedAt
    // The bytes on disk right now: the process dies here, no timer and no flush after this line.
    const killed = (backend.bytes as Uint8Array).slice()
    session.disconnect()
    const again = await restart(killed, store)
    expect(rooms.filter((room) => again.vault.contents.publishedProfileAt[room] !== version)).toEqual([])
    const profiles = countProfiles(again.session)
    await again.session.connect()
    await settle(200)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(profiles.channels).toEqual([])
  }, 300_000)

  it("a repair round cut midway: the next start forces only the rooms it had not reached", async () => {
    const { session, vault, backend, store, rooms } = await accountWithRooms(30)
    session.disconnect()
    // The round this version asks for, still to do on this device.
    delete vault.contents.profileRepairRound
    await session.flush()
    let killed: Uint8Array | null = null
    const reached: string[] = []
    const send = session.send.bind(session)
    session.send = async (channel, payload, options) => {
      await send(channel, payload, options)
      if (payload.t === "profile" && rooms.includes(channel)) {
        reached.push(channel)
        // The process dies after the tenth profile of the round is out.
        if (reached.length === 10) killed = (backend.bytes as Uint8Array).slice()
      }
    }
    await session.connect()
    await until(() => killed !== null, "ten profiles of the round out", 60_000)
    session.disconnect()
    const done = reached.slice(0, 10)
    const again = await restart(killed as unknown as Uint8Array, store)
    const profiles = countProfiles(again.session)
    await again.session.connect()
    await until(() => again.vault.contents.profileRepairRound !== undefined, "the round recorded on the next start", 120_000)
    expect(profiles.channels.filter((room) => done.includes(room))).toEqual([])
    expect(profiles.channels.length).toBeLessThanOrEqual(rooms.length - 10 + 1)
  }, 300_000)
})

describe("P5: what this connection sent in profiles, by reason", () => {
  it("counts each profile and its bytes under joined, changed, newcomer, request and repair", async () => {
    const { session, rooms } = await accountWithRooms(4)
    // A new connection starts from zero, and an unchanged profile adds nothing to it.
    session.disconnect()
    await session.connect()
    await settle(200)
    expect(session.profileSendStats().byReason).toEqual({
      joined: { count: 0, bytes: 0 },
      changed: { count: 0, bytes: 0 },
      newcomer: { count: 0, bytes: 0 },
      request: { count: 0, bytes: 0 },
      repair: { count: 0, bytes: 0 },
    })
    await session.updateProfile({ ...session.profile, statusText: "counted" })
    await session.publicarPerfilPendente()
    const { byReason, since } = session.profileSendStats()
    expect(byReason.changed.count).toBe(rooms.length)
    // The ciphertext of a profile with the portrait: more than the portrait itself.
    expect(byReason.changed.bytes).toBeGreaterThan(rooms.length * PORTRAIT_BYTES)
    expect(byReason.repair.count).toBe(0)
    expect(since).toBeLessThanOrEqual(Date.now())
    // A copy: whoever reads it cannot change the counters.
    byReason.changed.count = 0
    expect(session.profileSendStats().byReason.changed.count).toBe(rooms.length)

    await session.publishProfile([rooms[0]!], true, "request")
    expect(session.profileSendStats().byReason.request.count).toBe(1)
  }, 120_000)
})

describe("P2: a join or a reseat sends the whole profile only where this version never went", () => {
  it("a device re-seated in 95 rooms sends no whole profile, and says its seat is alive with the device signal", async () => {
    const ROOMS = 95
    const backend = new MemoryBackend()
    const vault = new Vault(backend)
    await vault.create("passphrase")
    const store = new ArmazemEmMemoria()
    const first = new Session(vault, { armazem: store })
    open.push(first)
    await first.createIdentity("localhost:8448")
    await first.connect()
    await settle()
    await first.updateProfile({ displayName: "Bento", donations: [], avatarDataUrl: portrait() })
    await first.publicarPerfilPendente()
    // Two seats per room: the first join and the reseat.
    await first.topUpKeyPackages(2 * ROOMS + 10)
    const socket = FakeSocket.all.at(-1) as FakeSocket
    const packages = socket.sent
      .filter((frame) => frame.t === "keypackage.publish")
      .flatMap((frame) => (frame.packages as string[]).map((wire) => fromBase64(wire)))
    expect(packages.length).toBeGreaterThanOrEqual(2 * ROOMS)

    const ana = generateIdentity(parseServerName("localhost:8448"))
    const groups = new Map<string, GroupSession>()
    let next = 0
    const seat = async (room: string, group: GroupSession): Promise<void> => {
      const added = await addMembers(group, [decodeKeyPackage(packages[next++] as Uint8Array)])
      groups.set(room, added.session)
      ;(FakeSocket.all.at(-1) as FakeSocket).answer({
        t: "channel.event",
        channel: room,
        seq: FakeSocket.seq++,
        kind: "welcome",
        ciphertext: toBase64(added.welcome),
        receivedAtMinute: 0,
      })
    }
    const rooms: string[] = []
    for (let i = 0; i < ROOMS; i++) {
      const room = moradaNova()
      rooms.push(room)
      await seat(room, await createChannel(ana, room))
    }
    const version = first.profile.updatedAt
    await until(() => rooms.every((room) => vault.contents.publishedProfileAt[room] === version), "the first join publishes in every room", 120_000)
    // The mark goes with the write before the send, and the count after it: wait for the last send too.
    await until(() => first.profileSendStats().byReason.joined.count >= ROOMS, "the last send is counted", 10_000)
    // The first join: the whole profile once per room, which is right.
    expect(first.profileSendStats().byReason.joined.count).toBe(ROOMS)
    expect(first.profileSendStats().byReason.changed.count).toBe(0)

    // The app starts again (a deaf device is re-seated at each start), then Ana re-seats it everywhere.
    await first.flush()
    await first.drenarArmazem()
    first.disconnect()
    const bento = (await restart(backend.bytes as Uint8Array, store)).session
    await bento.connect()
    await settle(200)
    const live = FakeSocket.all.at(-1) as FakeSocket

    const profiles = countProfiles(bento)
    const signals: string[] = []
    const send = bento.send.bind(bento)
    bento.send = async (channel, payload, options) => {
      if (payload.t === "typing" && payload.until === 0) signals.push(channel)
      return send(channel, payload, options)
    }
    // The reseat: Ana takes Bento's leaf out and seats him again with his next key package.
    for (const room of rooms) {
      const group = groups.get(room) as GroupSession
      const without = await removeMembers(group, memberLeaves(group, bento.identity.address as UserAddress))
      // The removal comes before the Welcome, as from a real server: a Welcome that nothing explains waits (G-2).
      for (const commit of without.commits) live.answer({ t: "channel.event", channel: room, seq: FakeSocket.seq++, kind: "handshake", ciphertext: toBase64(commit), receivedAtMinute: 0 })
      await seat(room, without.session)
    }
    await until(() => rooms.every((room) => signals.includes(room)), "the seat is said alive in every room", 120_000)
    await settle(200)
    expect(profiles.channels).toEqual([])
    expect(live.readyState).toBe(1)
  }, 300_000)
})

/** The profile frames (bigger than the portrait) this socket put on the wire, with their sizes. */
function profileFrames(socket: FakeSocket, from = 0): number[] {
  return socket.sent
    .slice(from)
    .filter((frame) => frame.t === "channel.send" && typeof frame.ciphertext === "string" && frame.ciphertext.length > (PORTRAIT_BYTES * 4) / 3)
    .map((frame) => (frame.ciphertext as string).length)
}

describe("P4: one budget for whole profiles", () => {
  it("two background triggers in the same minute: at most six whole profiles, under 600 KB", async () => {
    const ROOMS = 20
    const { session, vault, rooms } = await accountWithRooms(ROOMS)
    expect(BUDGET).toEqual({ perWindow: 6, windowMs: 60_000 })
    Session.PROFILE_BUDGET_PER_WINDOW = BUDGET.perWindow
    // A minute after the set-up: its sends no longer count against the budget.
    delete vault.contents.profileSendQueue
    const socket = FakeSocket.all.at(-1) as FakeSocket
    const from = socket.sent.length

    // A request in every room, and in the same minute the repair round (an edit is not held: A-117).
    await session.publishProfile(rooms, true, "request")
    delete vault.contents.profileRepairRound
    // Let the echoes arrive: a send still without an echo at disconnect() is resent on the next connection (A-071).
    await settle(200)
    session.disconnect()
    await session.connect()
    await settle(200)
    const live = FakeSocket.all.at(-1) as FakeSocket
    const sent = [...profileFrames(socket, from), ...profileFrames(live)]
    const bytes = sent.reduce((sum, size) => sum + size, 0)
    console.log(`whole profiles in the minute: ${sent.length}, ${bytes} bytes`)
    expect(sent.length).toBe(6)
    expect(bytes).toBeLessThan(600_000)
    // The rest waits in the vault, not lost: the request in the rooms it did not reach.
    const waiting = rooms.slice(6)
    expect(waiting.every((room) => vault.contents.profileSendQueue?.channels[room] !== undefined)).toBe(true)
  }, 300_000)

  it("the queue survives a reload, and drains as the budget frees", async () => {
    const ROOMS = 20
    const { session, vault, backend, store, rooms } = await accountWithRooms(ROOMS)
    Session.PROFILE_BUDGET_PER_WINDOW = BUDGET.perWindow
    // A minute after the set-up: its sends no longer count against the budget.
    delete vault.contents.profileSendQueue
    // A background trigger (an edit is not held: A-117).
    await session.publishProfile(rooms, true, "request")
    const waiting = Object.keys(queueOf(vault)?.channels ?? {})
    expect(waiting.length).toBe(ROOMS - 6)

    // The tab dies with the queue on disk; the next start is past the minute.
    await session.flush()
    session.disconnect()
    Session.PROFILE_BUDGET_WINDOW_MS = 300
    const again = await restart(backend.bytes as Uint8Array, store)
    const profiles = countProfiles(again.session)
    await again.session.connect()
    await until(
      () => Object.keys(again.vault.contents.profileSendQueue?.channels ?? {}).length === 0 && profiles.channels.length >= waiting.length,
      "the queue drained after the reload",
      60_000,
    )
    expect([...profiles.channels].sort()).toEqual([...waiting].sort())
    expect(again.vault.contents.profileSendQueue?.channels ?? {}).toEqual({})
  }, 300_000)
})

describe("A-080: a device paired without its portrait holds that version back", () => {
  it("publishes nothing of that version until the portrait arrives, and an edit still goes", async () => {
    const { session, vault, rooms } = await accountWithRooms(3)
    // What the pairing snapshot left on a new device: the version, no portrait, nothing marked out yet.
    const version = session.profile.updatedAt
    vault.contents.profile = { displayName: "Ana", donations: [], updatedAt: version }
    vault.contents.publishedProfileAt = {}
    vault.contents.ownPortraitPending = version
    const profiles = countProfiles(session)
    expect(await session.publishProfile(rooms, true, "joined")).toEqual(rooms)
    expect(profiles.channels).toEqual([])
    expect(rooms.filter((room) => vault.contents.publishedProfileAt[room] !== undefined)).toEqual([])
    // The portrait came from a sibling: the same version goes out, whole.
    vault.contents.profile = { ...vault.contents.profile, avatarDataUrl: portrait() }
    expect(await session.publishProfile(rooms)).toEqual([])
    expect([...profiles.channels].sort()).toEqual([...rooms].sort())
    // Without the portrait again, an edit on this device is a new version: it is not held.
    profiles.channels.length = 0
    vault.contents.profile = { displayName: "Ana", donations: [], updatedAt: version }
    await session.updateProfile({ displayName: "Ana B", donations: [] })
    await session.publicarPerfilPendente()
    expect([...profiles.channels].sort()).toEqual([...rooms].sort())
  }, 120_000)
})

describe("A-117: the user's own edit is not held by the budget", () => {
  it("an edit reaches 30 channels in one minute", async () => {
    const ROOMS = 30
    const { session, vault, rooms } = await accountWithRooms(ROOMS)
    Session.PROFILE_BUDGET_PER_WINDOW = BUDGET.perWindow
    // A minute after the set-up: its sends no longer count against the budget.
    delete vault.contents.profileSendQueue
    const profiles = countProfiles(session)
    await session.updateProfile({ ...session.profile, bio: "everywhere" })
    await session.publicarPerfilPendente()
    const version = session.profile.updatedAt
    expect(rooms.filter((room) => vault.contents.publishedProfileAt[room] !== version)).toEqual([])
    expect(profiles.channels.length).toBe(ROOMS)
    expect(queueOf(vault)?.channels ?? {}).toEqual({})
    // The background triggers still keep the budget: the edit filled this minute, so a request waits.
    expect(await session.publishProfile([rooms[0]!], true, "request")).toEqual([rooms[0]])
    expect(queueOf(vault)?.channels[rooms[0]!]).toEqual({ force: true, reason: "request" })
  }, 300_000)

  it("10 status flips in one minute send at most the budget's whole profiles, and the last status wins", async () => {
    const ROOMS = 12
    const { session, vault, rooms } = await accountWithRooms(ROOMS)
    Session.PROFILE_BUDGET_PER_WINDOW = BUDGET.perWindow
    // A short window, so the drain after the flips fits in the test; the flips all fall inside one window.
    Session.PROFILE_BUDGET_WINDOW_MS = 10_000
    delete vault.contents.profileSendQueue
    // What each room receives: the status of every whole profile, in order.
    const received = new Map<string, unknown[]>()
    const send = session.send.bind(session)
    session.send = async (channel, payload, options) => {
      if (payload.t === "profile" && rooms.includes(channel)) received.set(channel, [...(received.get(channel) ?? []), payload.statusText])
      return send(channel, payload, options)
    }
    const started = Date.now()
    for (let i = 0; i < 10; i++) {
      await session.updateProfile({ ...session.profile, statusText: `status ${i}`, ...(i % 2 ? { activity: "ocupado" } : {}) })
      await session.publicarPerfilPendente()
    }
    expect(Date.now() - started).toBeLessThan(Session.PROFILE_BUDGET_WINDOW_MS)
    const duringFlips = [...received.values()].reduce((sum, list) => sum + list.length, 0)
    console.log(`whole profiles during 10 status flips: ${duringFlips}`)
    expect(duringFlips).toBeLessThanOrEqual(BUDGET.perWindow)
    expect(vault.contents.pendingProfileEdit).toBeUndefined()

    // The queue drains with the latest version, once per room.
    const before = new Map(rooms.map((room) => [room, received.get(room)?.length ?? 0]))
    const version = session.profile.updatedAt
    await until(() => rooms.every((room) => vault.contents.publishedProfileAt[room] === version), "the latest status in every room", 90_000)
    for (const room of rooms) {
      const list = received.get(room) ?? []
      expect(list.at(-1)).toBe("status 9")
      expect(list.length - (before.get(room) ?? 0)).toBeLessThanOrEqual(1)
    }
  }, 300_000)
})
