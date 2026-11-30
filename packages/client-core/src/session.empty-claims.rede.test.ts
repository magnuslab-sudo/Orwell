import { generateKeyPackages } from "@enclave/crypto"
import { Session } from "@enclave/client-core"
import { generateIdentity, identityFromPrivateKey, moradaDeSala, signDeviceManifest, toBase64, type AccountIdentity } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { Gateway } from "../../../apps/server/src/gateway.js"
import {
  ate,
  Cliente,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Empty key-package claims, braked on the client (24/11/2026).
 *
 * Production, 24 h: 2221 empty claims against 146 packages served. The empty pools
 * were mostly dead devices, and clients claimed them again on every pass with no
 * brake.
 */

let server: ServidorDeTeste
const open: ContaDeTeste[] = []
const raw: Cliente[] = []
const ORIGINAL = { brake: Session.EMPTY_CLAIM_BRAKE_MS, vazia: Gateway.RECLAMACAO_VAZIA_MS }
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterAll(async () => {
  await server?.fechar()
})
afterEach(() => {
  desligarContas(open.splice(0))
  for (const c of raw.splice(0)) c.fechar()
  Session.EMPTY_CLAIM_BRAKE_MS = ORIGINAL.brake
  Gateway.RECLAMACAO_VAZIA_MS = ORIGINAL.vazia
  vi.restoreAllMocks()
})

/** The `keypackage.claim` frames the sessions of this process send for `address`. */
function claimsFor(address: string): () => number {
  let n = 0
  const original = WebSocket.prototype.send
  vi.spyOn(WebSocket.prototype, "send").mockImplementation(function (this: WebSocket, data) {
    if (typeof data === "string" && data.includes('"t":"keypackage.claim"') && data.includes(address)) n++
    return original.call(this, data)
  })
  return () => n
}

async function newChannel(founder: ContaDeTeste): Promise<string> {
  const channel = moradaDeSala(server.casa)
  await founder.session.createSpaceChannel(channel)
  await ate(() => founder.session.founderOf(channel) === founder.address, "the channel is founded")
  return channel
}

/** An account on a raw socket, with a manifest listing its device and `ghost`, and packages for its device only. */
async function accountWithGhost(ghostAddedAt: number): Promise<AccountIdentity> {
  const eva = generateIdentity(server.casa)
  const ghost = identityFromPrivateKey(eva.signingPrivateKey, server.casa)
  const lig = await Cliente.ligarComCadeia(server.url, eva)
  raw.push(lig)
  const agora = Math.floor(Date.now() / 1000)
  lig.enviar({
    t: "manifest.publish",
    manifest: signDeviceManifest(eva.signingPrivateKey, {
      address: eva.address,
      version: 1,
      devices: [
        { deviceKey: eva.deviceSigningPublicKey, addedAt: agora },
        { deviceKey: ghost.deviceSigningPublicKey, addedAt: ghostAddedAt },
      ],
      signedAt: agora,
    }),
  })
  expect((await lig.proximoDe("manifest.published")).ok).toBe(true)
  const packages = await generateKeyPackages(eva, 5)
  lig.enviar({ t: "keypackage.publish", packages: packages.map((p) => toBase64(p.wire)), replace: false })
  await lig.ateAoPong()
  return eva
}

describe("empty claims", () => {
  it("after an empty answer, no new claim for that account while the brake holds", async () => {
    const [bruno] = await contasDeTeste(server, ["Bruno"], { salaComum: false })
    open.push(bruno!)
    // An account with no key packages at all.
    const eva = generateIdentity(server.casa)
    raw.push(await Cliente.ligarComCadeia(server.url, eva))
    const claims = claimsFor(eva.address)

    const um = await newChannel(bruno!)
    await expect(bruno!.session.seat(um, eva.address)).rejects.toThrow("that person has no invite keys")
    const depoisDoPrimeiro = claims()
    expect(depoisDoPrimeiro).toBeGreaterThanOrEqual(1)

    // A second seat in the brake window: refused here, nothing sent.
    const dois = await newChannel(bruno!)
    await expect(bruno!.session.seat(dois, eva.address)).rejects.toThrow("that person has no invite keys")
    await expect(bruno!.session.seat(um, eva.address)).rejects.toThrow("that person has no invite keys")
    expect(claims()).toBe(depoisDoPrimeiro)
  }, 120_000)

  it("the brake ends, and grows with each empty answer", async () => {
    Session.EMPTY_CLAIM_BRAKE_MS = 200
    Gateway.RECLAMACAO_VAZIA_MS = 1
    const [bruno] = await contasDeTeste(server, ["Bruno"], { salaComum: false })
    open.push(bruno!)
    const eva = generateIdentity(server.casa)
    raw.push(await Cliente.ligarComCadeia(server.url, eva))
    const claims = claimsFor(eva.address)
    const canal = await newChannel(bruno!)
    await expect(bruno!.session.seat(canal, eva.address)).rejects.toThrow("that person has no invite keys")
    const primeiro = claims()
    // 200 ms brake.
    await new Promise((resolve) => setTimeout(resolve, 250))
    await expect(bruno!.session.seat(canal, eva.address)).rejects.toThrow("that person has no invite keys")
    const segundo = claims()
    expect(segundo).toBeGreaterThan(primeiro)
    // Now 400 ms: 250 ms later it still holds.
    await new Promise((resolve) => setTimeout(resolve, 250))
    await expect(bruno!.session.seat(canal, eva.address)).rejects.toThrow("that person has no invite keys")
    expect(claims()).toBe(segundo)
  }, 120_000)

  it("a manifest device older than 14 days and never seen in a channel is not named", async () => {
    const [bruno] = await contasDeTeste(server, ["Bruno"], { salaComum: false })
    open.push(bruno!)
    const eva = await accountWithGhost(Math.floor(Date.now() / 1000) - 20 * 86_400)
    const canal = await newChannel(bruno!)
    await bruno!.session.seat(canal, eva.address)
    const claims = claimsFor(eva.address)
    await expect(bruno!.session.invite(canal, eva.address)).rejects.toThrow("that person is already in this channel")
    expect(claims()).toBe(0)
  }, 120_000)

  it("a manifest device whose claim came back empty is not named again for a day", async () => {
    const [bruno] = await contasDeTeste(server, ["Bruno"], { salaComum: false })
    open.push(bruno!)
    const eva = await accountWithGhost(Math.floor(Date.now() / 1000))
    const canal = await newChannel(bruno!)
    // The claim names Eva's devices: hers is served, the recent ghost has nothing.
    await bruno!.session.seat(canal, eva.address)
    const claims = claimsFor(eva.address)
    // The ghost is not named: no seat to give, nothing claimed.
    await expect(bruno!.session.invite(canal, eva.address)).rejects.toThrow("that person is already in this channel")
    expect(claims()).toBe(0)
  }, 120_000)
})
