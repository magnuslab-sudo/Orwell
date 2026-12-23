import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { assinarPedido } from "@enclave/client-core"
import { generateIdentity, parseServerName, ROTA_DO_RELATO } from "@enclave/protocol"
import { buildServer, type Enclave } from "./app.js"
import type { ServerConfig } from "./config.js"

/**
 * The folder of the logs people send is closed to everyone but the server's user.
 * Each file name carries a date and the start of an account address: with the
 * default mode, any other user of the machine could list them.
 */
const SERVER = "localhost:8994"
let enclave: Enclave | undefined
let dataDir = ""
afterEach(async () => {
  await enclave?.close()
  enclave = undefined
  rmSync(dataDir, { recursive: true, force: true })
})

async function start(): Promise<Enclave> {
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
  return enclave
}
const mode = (): number => statSync(join(dataDir, "relatos")).mode & 0o777

describe("the folder of the logs people send", () => {
  it("is made with mode 700", async () => {
    dataDir = mkdtempSync(join(tmpdir(), "enclave-log-folder-"))
    const server = await start()
    const identity = generateIdentity(parseServerName(SERVER))
    server.store.registerOrVerifyAccount(identity.address, identity.signingPublicKey)
    const reply = await server.app.inject({
      method: "POST",
      url: ROTA_DO_RELATO,
      payload: assinarPedido(identity, ROTA_DO_RELATO, { versao: "1.4.16", texto: "one line" }) as object,
      remoteAddress: "198.51.100.9",
    })
    expect(reply.statusCode).toBe(200)
    expect(mode()).toBe(0o700)
  })

  it("a folder an older server made with mode 755 is closed at start", async () => {
    dataDir = mkdtempSync(join(tmpdir(), "enclave-log-folder-"))
    mkdirSync(join(dataDir, "relatos"), { mode: 0o755 })
    expect(mode()).toBe(0o755)
    await start()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(mode()).toBe(0o700)
  })
})
