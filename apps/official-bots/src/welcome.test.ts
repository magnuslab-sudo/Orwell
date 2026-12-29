import { describe, expect, it } from "vitest"
import { testContext } from "./testHelpers.js"
import { startWelcome, type Community } from "./welcome.js"

const CHANNEL = "!c:example.org"
const ENTRY = { bot: "welcome", channel: CHANNEL, rooms: ["lobby"], name: "Welcome", settings: { welcomeText: "Welcome, {member}!", rulesText: "Be kind.", role: "member" } }

function fakeCommunity(members: string[]) {
  const memberListeners: ((channel: string) => void)[] = []
  const reactionListeners: Parameters<Community["onReaction"]>[0][] = []
  const roles = new Map<string, string[]>()
  const assigned: [string, string[]][] = []
  const deleted: string[] = []
  const community: Community = {
    self: "bot",
    members: () => [...members],
    onMembersChanged: (o) => (memberListeners.push(o), () => {}),
    onReaction: (o) => (reactionListeners.push(o), () => {}),
    rolesOf: (_, account) => roles.get(account) ?? [],
    assignRoles: async (_, account, list) => {
      if (account === "no-power") throw new Error("only an administrator may manage roles")
      roles.set(account, list)
      assigned.push([account, list])
    },
    deleteOwn: async (_, id) => void deleted.push(id),
  }
  return {
    community,
    assigned,
    deleted,
    roles,
    join: (account: string) => {
      members.push(account)
      memberListeners.forEach((o) => o(CHANNEL))
    },
    react: (author: string, target: string, emoji = "✅", remove = false) => reactionListeners.forEach((o) => o({ channel: CHANNEL, author, target, emoji, remove })),
  }
}

/** A clock the test moves by hand. */
function handClock() {
  const timers = new Map<number, () => void>()
  let next = 0
  return {
    clock: { setTimeout: (fn: () => void) => (timers.set(++next, fn), next), clearTimeout: (id: unknown) => void timers.delete(id as number) },
    timers,
    fire: () => {
      const all = [...timers.values()]
      timers.clear()
      all.forEach((fn) => fn())
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

describe("the welcome and rules bot", () => {
  it("greets nobody already there, posts the rules once, and greets a new member with a mention", async () => {
    const f = fakeCommunity(["bot", "ana", "rui"])
    const ctx = testContext(ENTRY)
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    expect(ctx.posted).toEqual([{ text: "Be kind.\n\nReact with ✅ to this message to accept the rules.", room: "lobby" }])
    f.join("eva")
    await settle()
    expect(ctx.posted[1]).toEqual({ text: "Welcome, @eva!", mentions: ["eva"], room: "lobby" })
    // A members event without a change greets nobody, and the rules stay one message.
    f.join("eva")
    await settle()
    expect(ctx.posted).toHaveLength(2)
    await plugin.stop()
  })

  it("gives the role on the accept reaction to the rules message only, keeping other roles", async () => {
    const f = fakeCommunity(["bot", "ana"])
    f.roles.set("ana", ["artist"])
    const ctx = testContext(ENTRY)
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    f.react("ana", "some-other-message")
    f.react("ana", "id-1", "👍")
    f.react("ana", "id-1", "✅", true)
    f.react("bot", "id-1")
    await settle()
    expect(f.assigned).toEqual([])
    f.react("ana", "id-1")
    f.react("ana", "id-1")
    await settle()
    expect(f.assigned).toEqual([["ana", ["artist", "member"]]])
    await plugin.stop()
  })

  it("changed rules go out again, and the reaction the new message asks for gives the role (K-7)", async () => {
    const f = fakeCommunity(["bot", "ana", "rui"])
    const first = testContext(ENTRY)
    await startWelcome(first as never, f.community).stop()
    // The person edits the bot: the same state, another emoji, then another text.
    const start = async (settings: object) => {
      const ctx = testContext({ ...ENTRY, settings: { ...ENTRY.settings, ...settings } })
      Object.assign(ctx.data, first.data)
      const plugin = startWelcome({ ...ctx, post: async (text: string, options: never) => (await ctx.post(text, options), [`id-new-${text.length}`]) } as never, f.community)
      await settle()
      return { ctx, stop: async () => (await plugin.stop(), Object.assign(first.data, ctx.data)) }
    }
    const emoji = await start({ acceptEmoji: "👍" })
    expect(emoji.ctx.posted.map((p) => p.text)).toEqual(["Be kind.\n\nReact with 👍 to this message to accept the rules."])
    const id = emoji.ctx.data["t/rules"] as string
    f.react("ana", "id-1", "👍")
    await settle()
    expect(f.assigned).toEqual([])
    f.react("ana", id, "👍")
    await settle()
    expect(f.assigned).toEqual([["ana", ["member"]]])
    await emoji.stop()

    const text = await start({ acceptEmoji: "👍", rulesText: "Be very kind." })
    expect(text.ctx.posted).toHaveLength(1)
    await text.stop()
    // The same rules again: nothing.
    const same = await start({ acceptEmoji: "👍", rulesText: "Be very kind.", welcomeText: "Hello {member}" })
    expect(same.ctx.posted).toEqual([])
    await same.stop()
  })

  it("the rules go to their own room, and the welcome to its room (1.4.21)", async () => {
    const f = fakeCommunity(["bot", "ana"])
    const ctx = testContext({ ...ENTRY, settings: { ...ENTRY.settings, rulesRoom: "rules" } })
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    f.join("eva")
    await settle()
    expect(ctx.posted.map((p) => [p.text.split("\n")[0], p.room])).toEqual([
      ["Be kind.", "rules"],
      ["Welcome, @eva!", "lobby"],
    ])
    await plugin.stop()
  })

  it("who joins later reads the rules: one new copy after them, and the old one is deleted (1.4.21)", async () => {
    const f = fakeCommunity(["bot", "ana"])
    const time = handClock()
    const ctx = { ...testContext({ ...ENTRY, settings: { ...ENTRY.settings, rulesRoom: "rules" } }), clock: time.clock }
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    const rules = () => ctx.posted.filter((p) => p.room === "rules")
    expect(rules()).toHaveLength(1)
    // Two people together: one post.
    f.join("eva")
    f.join("rui")
    await settle()
    expect(time.timers.size).toBe(1)
    time.fire()
    await settle()
    expect(rules()).toHaveLength(2)
    expect(f.deleted).toEqual(["id-1"])
    // The copy they read is the one that counts.
    f.react("eva", ctx.data["t/rules"] as string)
    await settle()
    // A reaction that was on its way to the copy just deleted counts too: the same rules.
    f.react("rui", "id-1")
    await settle()
    expect(f.assigned).toEqual([["eva", ["member"]], ["rui", ["member"]]])
    // Nobody new: nothing more. And a stop leaves no timer behind.
    f.join("eva")
    await settle()
    expect(time.timers.size).toBe(0)
    f.join("ivo")
    await settle()
    await plugin.stop()
    expect(time.timers.size).toBe(0)
  })

  it("a rules room chosen in an edit posts the rules there and deletes the old copy (1.4.21)", async () => {
    const f = fakeCommunity(["bot", "ana"])
    const first = testContext(ENTRY)
    const plugin = startWelcome(first as never, f.community)
    await settle()
    await plugin.stop()
    const ctx = testContext({ ...ENTRY, settings: { ...ENTRY.settings, rulesRoom: "rules" } })
    Object.assign(ctx.data, first.data)
    const again = startWelcome(ctx as never, f.community)
    await settle()
    expect(ctx.posted.map((p) => p.room)).toEqual(["rules"])
    expect(f.deleted).toEqual(["id-1"])
    await again.stop()
  })

  it("a bot from 1.4.19, with its rules already out, does not post them again after the update (K-7)", async () => {
    const f = fakeCommunity(["bot", "ana"])
    const ctx = testContext(ENTRY)
    ctx.data["t/rules"] = "old-id"
    ctx.data["t/known"] = ["ana"]
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    expect(ctx.posted).toEqual([])
    f.react("ana", "old-id")
    await settle()
    expect(f.assigned).toEqual([["ana", ["member"]]])
    await plugin.stop()
  })

  it("without the power to give roles, logs once and keeps greeting", async () => {
    const f = fakeCommunity(["bot", "ana"])
    const ctx = testContext(ENTRY)
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    f.react("no-power", "id-1")
    f.react("no-power", "id-1")
    f.join("eva")
    await settle()
    expect(ctx.lines.filter((l) => l.includes("could not give the role"))).toHaveLength(1)
    expect(ctx.posted.at(-1)?.text).toBe("Welcome, @eva!")
    await plugin.stop()
  })

  it("does not seed while the bot is not in yet, and a text without {member} starts with the mention", async () => {
    const members: string[] = []
    const f = fakeCommunity(members)
    const ctx = testContext({ ...ENTRY, settings: { welcomeText: "Read the rules." } })
    const plugin = startWelcome(ctx as never, f.community)
    await settle()
    expect(ctx.data["t/known"]).toBeUndefined()
    f.join("bot")
    f.join("ana")
    await settle()
    // The first list it sees is the seed: ana was there when the bot came in.
    f.join("eva")
    await settle()
    expect(ctx.posted).toEqual([{ text: "@eva Read the rules.", mentions: ["eva"], room: "lobby" }])
    await plugin.stop()
  })
})
