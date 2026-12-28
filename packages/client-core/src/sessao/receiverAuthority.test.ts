import { describe, expect, it } from "vitest"
import { DEVICE_STAMP_AHEAD_MAX_MS, STAMP_AHEAD_MAX_MS } from "@enclave/protocol"
import { registarApelido } from "../apelidos.js"
import { aplicarAtribuicao, type StoredPayload, type VaultContents } from "../vault.js"
import { competingStamp, effectiveStamp, FILL_ONLY_STAMP, laterAct } from "./actStamps.js"
import { markOf, replacesRecord } from "./receiverAuthority.js"

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const minute = (at: number): number => Math.floor(at / 60_000)

function orders<T>(list: readonly T[]): T[][] {
  if (list.length <= 1) return [[...list]]
  return list.flatMap((one, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [one, ...rest]))
}

/** What an author wrote, when the server took it, and whether they may. */
interface Act {
  name: string
  at: number
  seq: number
  received: number
  aut: boolean
}

const acts: Act[] = [
  { name: "founder", at: NOW, seq: 10, received: NOW, aut: true },
  { name: "slow clock", at: NOW - 3 * HOUR, seq: 11, received: NOW + 60_000, aut: true },
  { name: "ten hours ahead", at: NOW + 11 * HOUR, seq: 12, received: NOW + HOUR, aut: true },
  { name: "for ever", at: Number.MAX_SAFE_INTEGER, seq: 13, received: NOW + 2 * HOUR, aut: true },
  { name: "no authority", at: NOW + 3 * HOUR, seq: 14, received: NOW + 3 * HOUR, aut: false },
  { name: "fix", at: NOW + 4 * HOUR, seq: 15, received: NOW + 4 * HOUR, aut: true },
]

const marks = (act: Act, now: number): { at: number; seq: number; ef?: number } => {
  const ef = effectiveStamp(act.at, minute(act.received), now)
  return { at: act.at, seq: act.seq, ...(ef !== undefined ? { ef } : {}) }
}

describe("the order of arrival decides nothing", () => {
  // One device hears everything live, another catches up a week later.
  const clocks = [NOW + 4 * HOUR, NOW + 7 * 24 * HOUR]

  it("for a room, a category or the name", () => {
    for (const subset of [acts, acts.slice(0, 5), acts.slice(3, 5)]) {
      const winners = new Set<string>()
      for (const now of clocks) {
        for (const order of orders(subset)) {
          let held: (ReturnType<typeof marks> & { prov?: true; name: string }) | undefined
          for (const act of order) {
            const arriving = { ...marks(act, now), aut: act.aut }
            if (replacesRecord(held, arriving, now)) held = { ...marks(act, now), ...markOf({ aut: act.aut }), name: act.name }
          }
          winners.add(held?.name ?? "")
        }
      }
      expect(winners.size).toBe(1)
      expect([...winners][0]).toBe(subset === acts ? "fix" : subset.length === 5 ? "ten hours ahead" : "for ever")
    }
  })

  it("for roles, nicknames, bans and timeouts", () => {
    const allowed = acts.filter((act) => act.aut)
    for (const now of clocks) {
      for (const order of orders(allowed)) {
        const contents = { channelMemberRoles: {} } as unknown as VaultContents
        let ban: { at: number; order?: number; ef?: number; name: string } | undefined
        for (const act of order) {
          aplicarAtribuicao(contents, "!c", "@p", [act.name], { ...marks(act, now), por: "@f" }, now)
          registarApelido(contents, "!c", "@p", { ...marks(act, now), valor: act.name, por: "@p" }, now)
          const { seq, ...stamp } = marks(act, now)
          if (!ban || laterAct(ban, { ...stamp, order: seq }, now)) ban = { ...stamp, order: seq, name: act.name }
        }
        expect(contents.channelMemberRoles["!c"]?.["@p"]).toEqual(["fix"])
        expect(contents.apelidosDoCanal?.["!c"]?.["@p"]?.valor).toBe("fix")
        expect(ban?.name).toBe("fix")
      }
    }
  })
})

describe("the stamp that counts", () => {
  it("is the author's within the bound, the server's minute within a day, and nothing past it", () => {
    const at = minute(NOW)
    expect(effectiveStamp(NOW + STAMP_AHEAD_MAX_MS - 60_000, at, NOW)).toBeUndefined()
    expect(effectiveStamp(NOW + 10 * HOUR, at, NOW)).toBe(at * 60_000)
    expect(effectiveStamp(NOW + DEVICE_STAMP_AHEAD_MAX_MS + HOUR, at, NOW)).toBe(FILL_ONLY_STAMP)
    expect(effectiveStamp(NOW + 10 * HOUR, undefined, NOW)).toBe(FILL_ONLY_STAMP)
  })

  it("frees a record an older version stored with a date for ever", () => {
    const stored = { at: Number.MAX_SAFE_INTEGER, seq: 3, payload: {} as StoredPayload }
    expect(competingStamp(stored, NOW)).toBe(FILL_ONLY_STAMP)
    expect(replacesRecord(stored, { at: NOW, seq: 4, aut: true }, NOW)).toBe(true)
    expect(replacesRecord(stored, { at: NOW, seq: 4, aut: false }, NOW)).toBe(false)
  })
})
