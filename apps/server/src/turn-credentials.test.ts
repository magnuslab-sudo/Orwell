import { createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"
import { turnCredentials } from "./turn-credentials.js"

/**
 * The TURN username travels in clear on the wire (the USERNAME attribute of
 * RFC 8489). It must not carry the account id: anyone on the caller's network
 * would read which account the address belongs to.
 */
describe("turnCredentials", () => {
  const SECRET = "relay-secret-for-the-test"
  const NOW = Date.UTC(2026, 11, 23, 12, 0, 0)
  const ANA = "@a1b2c3d4e5f60718293a4b5c6d7e8f90:orwell.test"
  const BRUNO = "@0f9e8d7c6b5a49382716f5e4d3c2b1a0:orwell.test"

  it("does not carry the account id, in whole or in part", () => {
    const { username } = turnCredentials(ANA, SECRET, 600, NOW)
    expect(username).not.toContain("a1b2c3d4e5f60718293a4b5c6d7e8f90")
    expect(username).not.toContain("a1b2c3d4")
    expect(username).not.toContain("orwell.test")
  })

  it("is `<expiry>:<16 characters>`, the form coturn reads with use-auth-secret", () => {
    const { username } = turnCredentials(ANA, SECRET, 600, NOW)
    expect(username).toMatch(/^\d+:[A-Za-z0-9_-]{16}$/)
    expect(Number(username.split(":")[0])).toBe(Math.floor(NOW / 1000) + 600)
  })

  it("gives two accounts two names, and one account the same name all day (the relay's quota is per name)", () => {
    const name = (address: string | null, at: number): string => turnCredentials(address, SECRET, 600, at).username.split(":")[1] as string
    expect(name(ANA, NOW)).not.toBe(name(BRUNO, NOW))
    expect(name(ANA, NOW + 3_600_000)).toBe(name(ANA, NOW))
  })

  it("changes the name the next day, so nobody follows an account across days", () => {
    const name = (at: number): string => turnCredentials(ANA, SECRET, 600, at).username.split(":")[1] as string
    expect(name(NOW + 24 * 3_600_000)).not.toBe(name(NOW))
  })

  it("the credential is the one the relay computes from the shared secret", () => {
    const { username, credential } = turnCredentials(ANA, SECRET, 600, NOW)
    expect(credential).toBe(createHmac("sha1", SECRET).update(username).digest("base64"))
  })

  it("a connection with no account yet still gets a name, shared and without an id", () => {
    expect(turnCredentials(null, SECRET, 600, NOW).username).toMatch(/^\d+:[A-Za-z0-9_-]{16}$/)
  })
})
