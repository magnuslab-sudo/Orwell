import { describe, expect, it, vi } from "vitest"
import { SUPPORT_URL, openSupport, supportUrlAllowed } from "./support.js"

/** "Support Orwell on Ko-fi": one exact address, https only, opened outside the app. */
describe("the support link", () => {
  it("is the exact Ko-fi page, with no tracking parameters", () => {
    expect(SUPPORT_URL).toBe("https://ko-fi.com/orwell_eu")
  })

  it("the allowlist takes that exact address only", () => {
    expect(supportUrlAllowed("https://ko-fi.com/orwell_eu")).toBe(true)
    for (const other of [
      "http://ko-fi.com/orwell_eu",
      "https://ko-fi.com/someone_else",
      "https://ko-fi.com/orwell_eu/shop",
      "https://ko-fi.com/orwell_eu?ref=app",
      "https://ko-fi.com/orwell_eu#x",
      "https://www.ko-fi.com/orwell_eu",
      "https://ko-fi.com.evil.example/orwell_eu",
      "https://user@ko-fi.com/orwell_eu",
      "https://ko-fi.com:8443/orwell_eu",
      "javascript:alert(1)",
      "not a url",
    ]) {
      expect(supportUrlAllowed(other), other).toBe(false)
    }
  })

  it("opens the exact address with the system browser", async () => {
    const openExternal = vi.fn(async () => {})
    await openSupport(openExternal)
    expect(openExternal).toHaveBeenCalledWith("https://ko-fi.com/orwell_eu")
    expect(openExternal).toHaveBeenCalledTimes(1)
  })
})
