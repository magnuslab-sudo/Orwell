import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { assinarPedido } from "@enclave/client-core"
import { generateIdentity, parseServerName, ROTA_DOS_BUGS, ROTA_DO_RELATO, type AccountIdentity } from "@enclave/protocol"
import { buildServer, type Enclave } from "./app.js"
import { BUGS_POR_DIA_POR_IP } from "./bugs.js"
import type { ServerConfig } from "./config.js"
import { RELATOS_POR_HORA_POR_IP } from "./relato.js"
import { requestNetwork, widerNetworks } from "./request-network.js"

/**
 * The key of the per-address caps: an IPv4 address counts alone, an IPv6 address
 * counts as its /64. One customer line gets a whole /64, so counting each IPv6
 * address alone gave one person as many slots as they wanted.
 */
describe("requestNetwork", () => {
  it("keeps an IPv4 address as it is", () => {
    expect(requestNetwork("203.0.113.7")).toBe("203.0.113.7")
    expect(requestNetwork("203.0.113.8")).not.toBe(requestNetwork("203.0.113.7"))
  })

  it("reads an IPv4 address inside IPv6 as that IPv4 address", () => {
    expect(requestNetwork("::ffff:203.0.113.7")).toBe("203.0.113.7")
  })

  it("gives every address of one /64 the same key, in any spelling", () => {
    const key = requestNetwork("2001:db8:12:3400::1")
    expect(requestNetwork("2001:db8:12:3400:ffff:ffff:ffff:ffff")).toBe(key)
    expect(requestNetwork("2001:0DB8:0012:3400:0:0:0:2")).toBe(key)
    expect(requestNetwork("2001:db8:12:3400:1::%eth0")).toBe(key)
    expect(key).not.toContain("ffff")
  })

  it("separates two /64 of the same /56", () => {
    expect(requestNetwork("2001:db8:12:3401::1")).not.toBe(requestNetwork("2001:db8:12:3400::1"))
  })

  it("names the /56 and the /48 of an IPv6 address, and nothing for the rest", () => {
    expect(widerNetworks("2001:DB8:12:34ab::1")).toEqual(["2001:0db8:0012:3400::/56", "2001:0db8:0012::/48"])
    for (const other of ["203.0.113.7", "::ffff:203.0.113.7", "not an address", undefined]) expect(widerNetworks(other)).toEqual([])
  })

  it("never returns an empty key: text that is not an address counts as itself", () => {
    expect(requestNetwork("")).toBe("?")
    expect(requestNetwork(undefined)).toBe("?")
    expect(requestNetwork("not-an-address")).toBe("not-an-address")
  })
})

const SERVER = "localhost:8991"
let enclave: Enclave
let dataDir: string

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "enclave-request-network-"))
  const config: ServerConfig = {
    serverName: parseServerName(SERVER),
    bindHost: "127.0.0.1",
    bindPort: 0,
    dataDir,
    databasePath: join(dataDir, "test.sqlite"),
    sfuPort: 0,
    sfuAnnouncedIp: "",
    retentionDays: 30,
    allowlist: [],
    turnUrls: [],
    turnSecret: "",
    turnTtl: 600,
    communityMode: false,
    commonRoom: "",
  }
  enclave = await buildServer(config)
}, 30_000)

afterAll(async () => {
  await enclave?.close()
  rmSync(dataDir, { recursive: true, force: true })
})

function account(): AccountIdentity {
  const identity = generateIdentity(parseServerName(SERVER))
  enclave.store.registerOrVerifyAccount(identity.address, identity.signingPublicKey)
  return identity
}

const DETAILS = { versao: "1.4.16", plataforma: "web", sistema: "macOS 15", browser: "Firefox 140", lingua: "en", erros: [], ligacao: "online", sincronia: "em-dia" }

describe("the per-address caps count one IPv6 /64 as one caller", () => {
  it("bug reports: the cap of one address holds for 21 accounts on 21 addresses of the same /64", async () => {
    const codes: number[] = []
    for (let i = 0; i <= BUGS_POR_DIA_POR_IP; i++) {
      const reply = await enclave.app.inject({
        method: "POST",
        url: ROTA_DOS_BUGS,
        payload: assinarPedido(account(), ROTA_DOS_BUGS, { v: 1, descricao: `Report ${i}.`, detalhes: DETAILS, contacto: false }) as object,
        remoteAddress: `2001:db8:aa:1:${(i + 1).toString(16)}::1`,
      })
      codes.push(reply.statusCode)
    }
    expect(codes.slice(0, BUGS_POR_DIA_POR_IP).every((code) => code === 200)).toBe(true)
    expect(codes[BUGS_POR_DIA_POR_IP]).toBe(429)
    // Another /64 is another caller.
    const other = await enclave.app.inject({
      method: "POST",
      url: ROTA_DOS_BUGS,
      payload: assinarPedido(account(), ROTA_DOS_BUGS, { v: 1, descricao: "From another network.", detalhes: DETAILS, contacto: false }) as object,
      remoteAddress: "2001:db8:aa:2::1",
    })
    expect(other.statusCode).toBe(200)
  })

  it("logs sent by the app: the same", async () => {
    const codes: number[] = []
    for (let i = 0; i <= RELATOS_POR_HORA_POR_IP; i++) {
      const reply = await enclave.app.inject({
        method: "POST",
        url: ROTA_DO_RELATO,
        payload: assinarPedido(account(), ROTA_DO_RELATO, { versao: "1.4.16", texto: `line ${i}` }) as object,
        remoteAddress: `2001:db8:bb:1:${(i + 1).toString(16)}::1`,
      })
      codes.push(reply.statusCode)
    }
    expect(codes.slice(0, RELATOS_POR_HORA_POR_IP).every((code) => code === 200)).toBe(true)
    expect(codes[RELATOS_POR_HORA_POR_IP]).toBe(429)
  })
})
