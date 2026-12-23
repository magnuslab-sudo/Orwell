import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"
import { fetchLinkPreview, PREVIEW_TOTAL_MS } from "./link-preview.js"

/**
 * A preview has a deadline for the whole of it, not only an idle timeout per
 * request. A page that sent one byte every few seconds never tripped the idle
 * timeout and held one of the server's preview places for hours.
 *
 * The test server is on loopback, which the guard refuses, so the test passes its
 * own name resolution. Nothing else passes one.
 */
let slow: Server | undefined
let sockets = 0
afterEach(async () => {
  slow?.closeAllConnections()
  await new Promise<void>((resolve) => (slow ? slow.close(() => resolve()) : resolve()))
  slow = undefined
})

/** Sends the headers, then one byte every 50 ms, for ever. */
async function dripServer(): Promise<number> {
  sockets = 0
  slow = createServer((_request, response) => {
    sockets += 1
    response.writeHead(200, { "content-type": "text/html" })
    const timer = setInterval(() => response.write("<"), 50)
    response.on("close", () => {
      clearInterval(timer)
      sockets -= 1
    })
  })
  await new Promise<void>((resolve) => slow!.listen(0, "127.0.0.1", () => resolve()))
  return (slow.address() as AddressInfo).port
}

const toLoopback = ((_host: string, options: { all?: boolean }, callback: (error: Error | null, address: unknown, family?: number) => void) => {
  if (options.all) callback(null, [{ address: "127.0.0.1", family: 4 }])
  else callback(null, "127.0.0.1", 4)
}) as never

describe("the deadline of a whole preview", () => {
  it("is 10 seconds", () => {
    expect(PREVIEW_TOTAL_MS).toBe(10_000)
  })

  it("a page that drips bytes for ever is given up at the deadline, and its connection is closed", async () => {
    const port = await dripServer()
    const started = Date.now()
    await expect(fetchLinkPreview(`http://slow.test:${port}/`, { totalMs: 400, lookup: toLoopback })).rejects.toThrow("took too long")
    expect(Date.now() - started).toBeLessThan(2_000)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(sockets).toBe(0)
  }, 4_000)
})
