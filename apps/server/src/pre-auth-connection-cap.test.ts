import { afterEach, describe, expect, it, vi } from "vitest"
import { WebSocket } from "ws"
import { generateIdentity } from "@enclave/protocol"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { Gateway } from "./gateway.js"

/**
 * Connections that have not signed in yet are capped, per network and in total.
 *
 * A connection may stay 30 seconds without signing in. With no cap, thousands of
 * them from one IPv6 /64 held every connection of the front proxy, and each cost
 * memory here. A refused connection is closed with 1013 ("try again later") before
 * anything is allocated for it; the app reconnects with its usual back-off.
 *
 * The test talks from loopback, a trusted proxy, so X-Forwarded-For is the address
 * the server reads. A connection with no header is loopback itself and is only
 * counted in the total.
 */

let server: ServidorDeTeste | undefined
const open: WebSocket[] = []
afterEach(async () => {
  for (const socket of open.splice(0)) socket.terminate()
  await server?.fechar()
  server = undefined
})

/** Opens a socket and reports how it ended up 300 ms later: still open, or closed with which code. */
function connect(url: string, ip?: string): Promise<{ socket: WebSocket; closed: number | null }> {
  const socket = new WebSocket(url, ip ? { headers: { "x-forwarded-for": ip } } : {})
  open.push(socket)
  return new Promise((resolve, reject) => {
    let closed: number | null = null
    socket.once("error", reject)
    socket.once("close", (code) => {
      closed = code
    })
    socket.once("open", () => setTimeout(() => resolve({ socket, closed }), 300))
  })
}

describe("connections that have not signed in", () => {
  it("one IPv6 /64 holds at most the per-network cap, whatever the address inside it", async () => {
    server = await levantarServidor()
    const cap = Gateway.PRE_AUTH_PER_NETWORK
    const first = await Promise.all(Array.from({ length: cap }, (_, i) => connect(server!.url, `2001:db8:77:1:${(i + 1).toString(16)}::1`)))
    expect(first.filter((c) => c.closed === null)).toHaveLength(cap)

    const over = await connect(server.url, "2001:db8:77:1:ffff::9")
    expect(over.closed).toBe(1013)

    // Another /64, and an IPv4 address, are other callers.
    expect((await connect(server.url, "2001:db8:77:2::1")).closed).toBeNull()
    expect((await connect(server.url, "203.0.113.50")).closed).toBeNull()

    // A place frees when one of the waiting connections goes.
    first[0]!.socket.terminate()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect((await connect(server.url, "2001:db8:77:1:abcd::1")).closed).toBeNull()
  })

  // B-3: a customer with a whole /48 filled the total from 86 of its /64, and nobody else got in.
  it("one IPv6 /56 and one /48 have a cap of their own", async () => {
    server = await levantarServidor()
    const at = (third: string, i: number): string => `2001:db8:${third}${(i % 256).toString(16).padStart(2, "0")}::${(i + 1).toString(16)}`
    const inOne56 = await Promise.all(Array.from({ length: Gateway.PRE_AUTH_PER_56 }, (_, i) => connect(server!.url, at("88:1a", i))))
    expect(inOne56.filter((c) => c.closed === null)).toHaveLength(Gateway.PRE_AUTH_PER_56)
    expect((await connect(server.url, "2001:db8:88:1aff::1")).closed).toBe(1013)

    const rest = Gateway.PRE_AUTH_PER_48 - Gateway.PRE_AUTH_PER_56
    const inThe48 = await Promise.all(Array.from({ length: rest }, (_, i) => connect(server!.url, `2001:db8:88:${(0x2000 + i * 8).toString(16)}::1`)))
    expect(inThe48.filter((c) => c.closed === null)).toHaveLength(rest)
    expect((await connect(server.url, "2001:db8:88:ff00::1")).closed).toBe(1013)
    expect((await connect(server.url, "2001:db8:89:ff00::1")).closed).toBeNull()
  }, 30_000)

  // N-4: a proxy that hides its callers gave them all one address, and 24 waiting ones shut everybody out.
  it("a private address is the proxy and has no cap of its own, and the operator is told once", async () => {
    const lines: string[] = []
    const log = vi.spyOn(Gateway, "registar").mockImplementation((line) => void lines.push(line))
    try {
      server = await levantarServidor()
      const many = await Promise.all(Array.from({ length: Gateway.PRE_AUTH_PER_NETWORK + 6 }, () => connect(server!.url, "172.20.0.1")))
      expect(many.filter((c) => c.closed !== null)).toHaveLength(0)
      expect(lines.filter((line) => line.includes("the proxy in front hides"))).toHaveLength(1)
    } finally {
      log.mockRestore()
    }
  })

  it("with the total full, the network that holds most gives up its oldest connection", async () => {
    server = await levantarServidor({ preAuthConnectionsInTotal: 5 })
    const crowd: Awaited<ReturnType<typeof connect>>[] = []
    for (let i = 0; i < 4; i++) crowd.push(await connect(server.url, `2001:db8:90:${i + 1}::1`))
    const alone = await connect(server.url, "203.0.113.9")
    const gone = new Promise<number>((resolve) => crowd[0]!.socket.once("close", resolve))
    const newcomer = await connect(server.url, "203.0.113.10")
    expect(newcomer.closed).toBeNull()
    expect(await gone).toBe(1013)
    expect([alone, ...crowd.slice(1)].map((c) => c.socket.readyState)).toEqual(Array(4).fill(WebSocket.OPEN))
    // The newcomer can sign in; the count did not drift.
    await Cliente.ligar(server.url, generateIdentity(server.casa))
  }, 30_000)

  it("the server holds at most the total cap, from any number of networks", async () => {
    server = await levantarServidor({ preAuthConnectionsInTotal: 5 })
    const five = await Promise.all(Array.from({ length: 5 }, (_, i) => connect(server!.url, `198.51.100.${i + 1}`)))
    expect(five.filter((c) => c.closed === null)).toHaveLength(5)
    const held = (): number => open.filter((socket) => socket.readyState === WebSocket.OPEN).length
    expect((await connect(server.url, "198.51.100.200")).closed).toBeNull()
    expect(held()).toBe(5)
    // Loopback (no header) counts in the total too.
    expect((await connect(server.url)).closed).toBeNull()
    expect(held()).toBe(5)
  })

  it("a connection that leaves no longer counts", async () => {
    server = await levantarServidor({ preAuthConnectionsInTotal: 2 })
    const a = await connect(server.url, "198.51.100.1")
    const b = await connect(server.url, "198.51.100.2")
    expect([a.closed, b.closed]).toEqual([null, null])
    a.socket.terminate()
    b.socket.terminate()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect((await connect(server.url, "198.51.100.3")).closed).toBeNull()
    expect((await connect(server.url, "198.51.100.4")).closed).toBeNull()
  })

  it("a connection that signs in no longer counts", async () => {
    server = await levantarServidor({ preAuthConnectionsInTotal: 2 })
    // Three sign-ins, one after the other, each still connected: more than the cap of 2.
    for (let i = 0; i < 3; i++) await Cliente.ligar(server.url, generateIdentity(server.casa))
    expect((await connect(server.url, "198.51.100.1")).closed).toBeNull()
    const second = await connect(server.url, "198.51.100.2")
    expect([second.closed, open[0]!.readyState]).toEqual([null, WebSocket.OPEN])
    // Only now is the total full: the oldest that waits makes room.
    expect((await connect(server.url, "198.51.100.3")).closed).toBeNull()
    expect(open[0]!.readyState).toBe(WebSocket.CLOSED)
  }, 30_000)
})
