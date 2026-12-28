import { afterEach, expect, it, vi } from "vitest"
import type { Profile } from "../bridge.js"
import { withArrivals, type ProfileArrival } from "./directoryArrivals.js"

afterEach(() => void vi.unstubAllGlobals())

const profile = (displayName: string, updatedAt: number, more: Partial<Profile> = {}): Profile => ({ displayName, updatedAt, donations: [], ...more })
const arrival = (sender: string, p: Profile, inlinePortrait = false): ProfileArrival => ({ sender, profile: p, inlinePortrait })

it("a page of profiles is one copy of the directory (R1-45)", () => {
  const directory = new Map(Array.from({ length: 500 }, (_, i) => [`@p${i}:s`, profile("old", 1)]))
  let copies = 0
  class CountedMap<K, V> extends Map<K, V> {
    constructor(from?: Iterable<readonly [K, V]>) {
      super(from)
      copies += 1
    }
  }
  vi.stubGlobal("Map", CountedMap)
  const next = withArrivals(directory, [...directory.keys()].map((sender) => arrival(sender, profile("new", 2))))
  expect(copies).toBe(1)
  expect([...next.values()].every((p) => p.displayName === "new")).toBe(true)
  expect(directory.get("@p0:s")?.displayName).toBe("old")
})

it("the newest wins, inside the page too, and an old one changes nothing", () => {
  const directory = new Map([["@a:s", profile("three", 3)]])
  expect(withArrivals(directory, [arrival("@a:s", profile("two", 2))])).toBe(directory)
  const next = withArrivals(directory, [arrival("@a:s", profile("five", 5)), arrival("@a:s", profile("four", 4))])
  expect(next.get("@a:s")?.displayName).toBe("five")
})

it("an inline portrait keeps the known reference; without one the portrait goes", () => {
  const avatarRef = { sha256: "x" } as unknown as NonNullable<Profile["avatarRef"]>
  const directory = new Map([["@a:s", profile("A", 1, { avatarRef })]])
  expect(withArrivals(directory, [arrival("@a:s", profile("B", 2), true)]).get("@a:s")).toMatchObject({ displayName: "B", avatarRef })
  expect(withArrivals(directory, [arrival("@a:s", profile("B", 2))]).get("@a:s")?.avatarRef).toBeUndefined()
})
