import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  CAPACIDADE_ULTIMO_USO,
  generateIdentity,
  identityFromPrivateKey,
  PROTOCOL_VERSION,
  signDeviceManifest,
  toBase64,
  type Identity,
} from "@enclave/protocol"
import { WebSocket } from "ws"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { currentDay, openDatabase } from "./db.js"

/**
 * The last-use day of each device (1.4.0, decision D3).
 *
 * The server writes the DAY a device logs in, and returns it in
 * `manifest.result` only to a connection of the same account. Nothing else
 * about use is stored, and other accounts never see it.
 */

let servidor: ServidorDeTeste
const abertos: Cliente[] = []

beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)

afterEach(() => {
  for (const cliente of abertos.splice(0)) cliente.fechar()
})

afterAll(async () => {
  await servidor?.fechar()
})

function aparelhosDaConta(n: number): Identity[] {
  const conta = generateIdentity(servidor.casa)
  return Array.from({ length: n }, () => identityFromPrivateKey(conta.signingPrivateKey, servidor.casa))
}

function manifesto(aparelhos: readonly Identity[], version: number) {
  const primeiro = aparelhos[0]!
  return signDeviceManifest(primeiro.signingPrivateKey!, {
    address: primeiro.address,
    version,
    devices: aparelhos.map((aparelho) => ({ deviceKey: aparelho.deviceSigningPublicKey, addedAt: 1 })),
    signedAt: 1,
  })
}

describe("last-use day of devices", () => {
  it("the server announces the capability in hello.ok", async () => {
    const socket = new WebSocket(servidor.url)
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve())
      socket.once("error", reject)
    })
    const ola = new Promise<{ capabilities: string[] }>((resolve) =>
      socket.once("message", (raw: Buffer) => resolve(JSON.parse(raw.toString("utf8")) as { capabilities: string[] })),
    )
    socket.send(JSON.stringify({ t: "hello", version: PROTOCOL_VERSION }))
    expect((await ola).capabilities).toContain(CAPACIDADE_ULTIMO_USO)
    socket.close()
  })

  it("returns today's day for each device that logged in, to the same account only", async () => {
    const [a, b, c] = aparelhosDaConta(3)
    const primeiro = await Cliente.ligarComCadeia(servidor.url, a!)
    abertos.push(primeiro)
    primeiro.enviar({ t: "manifest.publish", manifest: manifesto([a!, b!, c!], 1) })
    expect((await primeiro.proximoDe("manifest.published")).ok).toBe(true)
    const segundo = await Cliente.ligarComCadeia(servidor.url, b!)
    abertos.push(segundo)

    primeiro.enviar({ t: "manifest.get", address: a!.address })
    const proprio = await primeiro.proximoDe("manifest.result")
    const hoje = currentDay()
    expect(proprio.lastSeen).toEqual(
      expect.arrayContaining([
        { deviceKey: toBase64(a!.deviceSigningPublicKey), day: hoje },
        { deviceKey: toBase64(b!.deviceSigningPublicKey), day: hoje },
      ]),
    )
    // C never logged in: no day, not a made-up one.
    expect(proprio.lastSeen?.some((linha) => linha.deviceKey === toBase64(c!.deviceSigningPublicKey))).toBe(false)

    const [outro] = aparelhosDaConta(1)
    const estranho = await Cliente.ligarComCadeia(servidor.url, outro!)
    abertos.push(estranho)
    estranho.enviar({ t: "manifest.get", address: a!.address })
    const alheio = await estranho.proximoDe("manifest.result")
    expect(alheio.manifest?.address).toBe(a!.address)
    expect(alheio.lastSeen).toBeUndefined()
  })

  it("a hello without capabilities (the account-file handover) does not count as a use", async () => {
    const [a, b] = aparelhosDaConta(2)
    const primeiro = await Cliente.ligarComCadeia(servidor.url, a!)
    abertos.push(primeiro)
    primeiro.enviar({ t: "manifest.publish", manifest: manifesto([a!, b!], 1) })
    expect((await primeiro.proximoDe("manifest.published")).ok).toBe(true)
    const passagem = await Cliente.ligarComCadeia(servidor.url, b!, { capacidades: [] })
    abertos.push(passagem)
    passagem.enviar({ t: "manifest.get", address: a!.address })
    const lido = await passagem.proximoDe("manifest.result")
    expect(lido.lastSeen?.map((linha) => linha.deviceKey)).toEqual([toBase64(a!.deviceSigningPublicKey)])
  })
})

describe("migration", () => {
  it("adds last_seen_day to a database from before 1.4.0, and keeps its rows", () => {
    const pasta = mkdtempSync(join(tmpdir(), "orwell-ultimo-uso-"))
    try {
      const caminho = join(pasta, "antiga.db")
      const antiga = new DatabaseSync(caminho)
      antiga.exec(
        "CREATE TABLE devices (address TEXT NOT NULL, device_key BLOB NOT NULL, added_minute INTEGER NOT NULL, PRIMARY KEY (address, device_key))",
      )
      antiga.prepare("INSERT INTO devices (address, device_key, added_minute) VALUES (?, ?, ?)").run("@a:x", new Uint8Array(32), 5)
      antiga.close()
      const aberta = openDatabase(caminho)
      const colunas = (aberta.prepare("PRAGMA table_info(devices)").all() as { name: string }[]).map((coluna) => coluna.name)
      expect(colunas).toContain("last_seen_day")
      const linha = aberta.prepare("SELECT added_minute, last_seen_day FROM devices").get() as { added_minute: number; last_seen_day: number | null }
      expect(linha).toEqual({ added_minute: 5, last_seen_day: null })
      aberta.close()
      // Twice: the step is idempotent.
      openDatabase(caminho).close()
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})
