import { describe, expect, it } from "vitest"
import { newRoleId } from "./newRoleId.js"

describe("the id of a new role (L-1)", () => {
  it("never repeats, so a role created again does not reach who had the deleted one", () => {
    const ids = Array.from({ length: 50 }, () => newRoleId("Moderação"))
    expect(new Set(ids).size).toBe(50)
    for (const id of ids) expect(id).toMatch(/^moderacao-[0-9a-f]{8}$/)
  })

  it("fits the wire, whatever the name", () => {
    expect(newRoleId("x".repeat(200)).length).toBeLessThanOrEqual(32)
    expect(newRoleId("???")).toMatch(/^papel-[0-9a-f]{8}$/)
  })
})
