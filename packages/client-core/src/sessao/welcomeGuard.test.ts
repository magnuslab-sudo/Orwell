import { describe, expect, it } from "vitest"
import { HeldWelcomes, judgeWelcome, noteMovedPast, noteStillHere, type WelcomeFacts } from "./welcomeGuard.js"

type Held = NonNullable<WelcomeFacts["held"]>
const held = (extra: Partial<Held> = {}): Held => ({
  epoch: 5n,
  accounts: new Set(["me", "founder", "member"]),
  removed: false,
  removedBy: null,
  movedTo: null,
  ...extra,
})
const facts = (extra: Partial<WelcomeFacts> = {}): WelcomeFacts => ({
  me: "me",
  signer: "member",
  signerRevoked: false,
  accounts: new Set(["me", "member"]),
  epoch: 9n,
  directWith: null,
  owner: "founder",
  feed: false,
  held: held(),
  ...extra,
})

describe("a Welcome for a channel this device hears", () => {
  it("waits, whoever in the channel or outside it signed it", () => {
    expect(judgeWelcome(facts())).toBe("hold")
    expect(judgeWelcome(facts({ signer: "stranger" }))).toBe("hold")
  })
  it("is taken from the founder, who made the channel again, and from another device of this account", () => {
    expect(judgeWelcome(facts({ signer: "founder", epoch: 1n }))).toBe("adopt")
    expect(judgeWelcome(facts({ signer: "me" }))).toBe("adopt")
  })
  it("is never taken from a revoked device, not even the founder's", () => {
    expect(judgeWelcome(facts({ signer: "founder", signerRevoked: true }))).toBe("refuse")
  })
})

describe("a Welcome after our own removal", () => {
  it("is the new seat if the one who removed us signed it, and waits otherwise", () => {
    expect(judgeWelcome(facts({ held: held({ removed: true, removedBy: "member" }) }))).toBe("adopt")
    expect(judgeWelcome(facts({ signer: "stranger", held: held({ removed: true, removedBy: "member" }) }))).toBe("hold")
  })
  it("after a restart nobody remembers who removed us: any member of that moment", () => {
    expect(judgeWelcome(facts({ held: held({ removed: true }) }))).toBe("adopt")
    expect(judgeWelcome(facts({ signer: "stranger", held: held({ removed: true }) }))).toBe("hold")
  })
})

describe("a Welcome for a channel that went on without us", () => {
  it("is taken from a member we knew, and said when we did not know the signer", () => {
    expect(judgeWelcome(facts({ held: held({ movedTo: 7n }) }))).toBe("adopt")
    expect(judgeWelcome(facts({ signer: "newer", held: held({ movedTo: 7n }) }))).toBe("adopt-and-tell")
  })
  it("waits when we caught up since, or when it opens an epoch we already passed", () => {
    expect(judgeWelcome(facts({ held: held({ movedTo: 5n }) }))).toBe("hold")
    expect(judgeWelcome(facts({ epoch: 5n, held: held({ movedTo: 7n }) }))).toBe("hold")
  })
})

describe("a direct conversation and a feed", () => {
  const direct = { directWith: "peer", owner: null } as const
  it("takes no third account, on the first entry or later, whoever signs", () => {
    for (const group of [null, held()]) {
      expect(judgeWelcome(facts({ ...direct, held: group, signer: "stranger", accounts: new Set(["me", "peer", "stranger"]) }))).toBe("refuse")
      expect(judgeWelcome(facts({ ...direct, held: group, signer: "stranger", accounts: new Set(["me", "stranger"]) }))).toBe("refuse")
      expect(judgeWelcome(facts({ ...direct, held: group, signer: "peer", accounts: new Set(["me", "peer", "stranger"]) }))).toBe("refuse")
      expect(judgeWelcome(facts({ ...direct, held: group, signer: "peer", accounts: new Set(["me", "peer"]) }))).toBe("adopt")
    }
  })
  it("a feed without its owner is refused; with the owner, a first entry opens", () => {
    expect(judgeWelcome(facts({ feed: true, held: null }))).toBe("refuse")
    expect(judgeWelcome(facts({ feed: true, held: null, signer: "founder", accounts: new Set(["me", "founder"]) }))).toBe("adopt")
  })
})

describe("what waits, and what the channel reached", () => {
  it("holds each Welcome once, the newest eight, until it gets its verdict", () => {
    const waiting = new HeldWelcomes()
    const item = (n: number) => ({ signer: "mal", welcome: new Uint8Array([n]), seq: n, minute: undefined })
    expect(waiting.add("c", item(1))).toBe(true)
    expect(waiting.add("c", item(1))).toBe(false)
    waiting.add("c", { ...item(99), signer: "honest" })
    for (let n = 2; n <= 10; n++) waiting.add("c", item(n))
    // Whoever floods it loses their own, never someone else's.
    expect(waiting.of("c").map((w) => w.seq)).toEqual([99, 3, 4, 5, 6, 7, 8, 9, 10])
    waiting.drop("c", new Uint8Array([99]))
    waiting.drop("c", new Uint8Array([4]))
    expect(waiting.of("c")).toHaveLength(7)
    waiting.drop("c")
    expect(waiting.of("c")).toEqual([])
  })
  it("the epoch reached only goes up", () => {
    const contents: { epochsSeen?: Record<string, number> } = {}
    expect(noteMovedPast(contents, "c", 7n)).toBe(true)
    expect(noteMovedPast(contents, "c", 6n)).toBe(false)
    expect(noteMovedPast(contents, "c", 2n ** 63n)).toBe(false)
    expect(contents.epochsSeen).toEqual({ c: 7 })
    noteStillHere(contents, "c")
    expect(contents.epochsSeen).toEqual({})
  })
})
