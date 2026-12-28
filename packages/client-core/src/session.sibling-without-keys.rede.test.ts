import { deviceKeyAtLeaf, generateKeyPackages, leavesOf } from "@enclave/crypto"
import { Session } from "@enclave/client-core"
import { generateIdentity, identityFromPrivateKey, moradaDeSala, signDeviceManifest, toBase64, type Identity, type UserAddress } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  Cliente,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  recarregar,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * An account with several devices, some with no key packages left (1.4.20: A-5, A-7, I-3).
 *
 * The keep of unspent packages, the cap on wasted claims and the seat repair read the account
 * as one: a sibling with no keys switched the first two off, and the third took it out of the
 * channel with no way back.
 */

let server: ServidorDeTeste
const open: ContaDeTeste[] = []
const raw: Cliente[] = []
beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterAll(async () => {
  await server?.fechar()
})
afterEach(() => {
  desligarContas(open.splice(0))
  for (const c of raw.splice(0)) c.fechar()
})

const served = (): number => server.enclave.gateway.lugares.contagem().contagens.pacotesServidos.ultimaHora

/** An account of three devices on raw sockets; each publishes as many packages as `pools` says. */
async function accountOfThree(pools: [number, number, number]): Promise<Identity[]> {
  const eva = generateIdentity(server.casa)
  const devices = [eva, identityFromPrivateKey(eva.signingPrivateKey, server.casa), identityFromPrivateKey(eva.signingPrivateKey, server.casa)]
  const agora = Math.floor(Date.now() / 1000)
  for (const [i, device] of devices.entries()) {
    const line = await Cliente.ligarComCadeia(server.url, device)
    raw.push(line)
    if (i === 0) {
      line.enviar({
        t: "manifest.publish",
        manifest: signDeviceManifest(eva.signingPrivateKey, {
          address: eva.address,
          version: 1,
          devices: devices.map((d) => ({ deviceKey: d.deviceSigningPublicKey, addedAt: agora })),
          signedAt: agora,
        }),
      })
      expect((await line.proximoDe("manifest.published")).ok).toBe(true)
    }
    if (pools[i]! > 0) {
      const packages = await generateKeyPackages(device, pools[i]!)
      line.enviar({ t: "keypackage.publish", packages: packages.map((p) => toBase64(p.wire)), replace: false })
      await line.ateAoPong()
    }
  }
  return devices
}

async function newChannel(founder: ContaDeTeste, member: ContaDeTeste): Promise<string> {
  const channel = moradaDeSala(server.casa)
  await founder.session.createSpaceChannel(channel)
  await ate(() => founder.session.founderOf(channel) === founder.address, "the channel is founded")
  await founder.session.seat(channel, member.address)
  await ate(() => member.session.channels.includes(channel), "the member is in the channel", 15_000)
  return channel
}

/** Bruno and Carla seat Eva at the same time until one of them loses the epoch and keeps a package. */
async function raceFor(eva: Identity, bruno: ContaDeTeste, carla: ContaDeTeste): Promise<ContaDeTeste> {
  for (let round = 0; round < 6; round++) {
    const channel = await newChannel(bruno, carla)
    await Promise.allSettled([bruno.session.seat(channel, eva.address), carla.session.seat(channel, eva.address)])
    const loser = [bruno, carla].find((c) => c.session.pacotesPorGastar(eva.address) === 1)
    if (loser) return loser
  }
  throw new Error("nobody lost the race")
}

describe("an account with siblings that have no key packages", () => {
  it("the package kept from a lost race is used, and no other is claimed (A-5)", async () => {
    const [bruno, carla] = (await contasDeTeste(server, ["Bruno", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(bruno, carla)
    const [eva] = await accountOfThree([30, 0, 0])
    const loser = await raceFor(eva!, bruno, carla)

    // The loser founds it: its accepted commits end the server's hold on its claims.
    const channel = await newChannel(loser, loser === bruno ? carla : bruno)
    const before = served()
    await loser.session.seat(channel, eva!.address)
    expect(loser.session.membersOf(channel).map(String)).toContain(eva!.address)
    expect(served()).toBe(before)
    expect(loser.session.pacotesPorGastar(eva!.address)).toBe(0)
  }, 180_000)

  it("the cap on wasted claims counts by device: siblings that wasted none do not lift it (A-5)", async () => {
    const [bruno, carla] = (await contasDeTeste(server, ["Bruno", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(bruno, carla)
    const [eva] = await accountOfThree([30, 0, 0])
    const loser = await raceFor(eva!, bruno, carla)
    const keepMs = Session.PACOTE_POR_GASTAR_MS
    const max = Session.WASTED_CLAIMS_MAX
    try {
      Session.PACOTE_POR_GASTAR_MS = 1
      Session.WASTED_CLAIMS_MAX = 1
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(loser.session.pacotesPorGastar(eva!.address)).toBe(0)
      const channel = await newChannel(loser, loser === bruno ? carla : bruno)
      const before = served()
      await expect(loser.session.seat(channel, eva!.address)).rejects.toThrow("that person has no invite keys")
      expect(served()).toBe(before)
    } finally {
      Session.PACOTE_POR_GASTAR_MS = keepMs
      Session.WASTED_CLAIMS_MAX = max
    }
  }, 180_000)

  it("a claim the server holds back says nothing about the devices: the next one is asked, and works (A-7)", async () => {
    const [bruno, carla] = (await contasDeTeste(server, ["Bruno", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(bruno, carla)
    const [eva] = await accountOfThree([30, 0, 0])
    const channel = await newChannel(bruno, carla)
    // The answer of a claim cap: empty, with `retryAfterMs`, and no `semChaves`.
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (this: WebSocket, data) {
      const frame = typeof data === "string" ? (JSON.parse(data) as { t: string; address?: string }) : null
      if (frame?.t === "keypackage.claim" && frame.address === eva!.address) {
        const answer = { t: "keypackage.claimed", address: eva!.address, keyPackage: null, keyPackages: [], manifest: null, retryAfterMs: 60_000 }
        setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(answer) })), 5)
        return
      }
      send.call(this, data)
    }
    try {
      await expect(bruno.session.seat(channel, eva!.address)).rejects.toThrow("that person has no invite keys")
    } finally {
      WebSocket.prototype.send = send
    }
    await bruno.session.seat(channel, eva!.address)
    expect(bruno.session.membersOf(channel).map(String)).toContain(eva!.address)
  }, 180_000)

  it("a repair of the whole account leaves in place the sibling with no key package to come back with (I-3)", async () => {
    const [bruno, carla] = (await contasDeTeste(server, ["Bruno", "Carla"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste]
    open.push(bruno, carla)
    // The third has one package: it is seated with it, and has none for the repair.
    const devices = await accountOfThree([30, 30, 1])
    const eva = devices[0]!
    const channel = await newChannel(bruno, carla)
    await bruno.session.seat(channel, eva.address)
    const leaves = (): (string | undefined)[] => {
      const tree = bruno.session.groupFor(channel)!.state.ratchetTree
      return leavesOf(tree, eva.address as UserAddress).map((leaf) => {
        const key = deviceKeyAtLeaf(tree, leaf)
        return key && toBase64(key)
      })
    }
    const all = devices.map((d) => toBase64(d.deviceSigningPublicKey)).sort()
    expect(leaves().sort()).toEqual(all)

    // Somebody spoke here and Eva never did: her seat looks dead, and all of it is repaired.
    await carla.session.send(channel, { t: "message", id: crypto.randomUUID(), body: "olá", sentAt: 1, mentions: [], attachments: [] })
    await ate(() => (bruno.vault.contents.transmitters?.[channel]?.length ?? 0) > 0, "Bruno heard Carla", 15_000)
    expect(await bruno.session.seat(channel, eva.address)).toBe("reseated")
    expect(leaves().sort()).toEqual(all)
  }, 180_000)

  it("an old device of this account with no keys is claimed once, not in every channel; a new one is always asked for (A-5)", async () => {
    const [bruno] = (await contasDeTeste(server, ["Bruno"], { salaComum: false })) as [ContaDeTeste]
    open.push(bruno)
    const me = bruno.session.identity
    const channels = [await alone(bruno), await alone(bruno)]
    const agora = Math.floor(Date.now() / 1000)
    const old = identityFromPrivateKey(me.signingPrivateKey, server.casa)
    const recent = identityFromPrivateKey(me.signingPrivateKey, server.casa)
    const claimed: string[][] = []
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (this: WebSocket, data) {
      const frame = typeof data === "string" ? (JSON.parse(data) as { t: string; address?: string; devices?: string[] }) : null
      if (frame?.t === "keypackage.claim" && frame.address === me.address) claimed.push(frame.devices ?? [])
      send.call(this, data)
    }
    try {
      bruno.session.disconnect()
      const line = await Cliente.ligarComCadeia(server.url, me)
      raw.push(line)
      line.enviar({
        t: "manifest.publish",
        manifest: signDeviceManifest(me.signingPrivateKey, {
          address: me.address,
          version: 50,
          devices: [
            { deviceKey: me.deviceSigningPublicKey, addedAt: agora - 9 * 86_400 },
            { deviceKey: old.deviceSigningPublicKey, addedAt: agora - 9 * 86_400 },
            { deviceKey: recent.deviceSigningPublicKey, addedAt: agora },
          ],
          signedAt: agora,
        }),
      })
      expect((await line.proximoDe("manifest.published")).ok).toBe(true)
      // The app opens again, and reads the account's manifest.
      const again = await recarregar(bruno)
      open.push(again)
      again.session.loadIdentity()
      await again.session.connect()
      for (const channel of channels) await again.session.seat(channel, me.address).catch(() => {})
    } finally {
      WebSocket.prototype.send = send
    }
    const of = (d: Identity) => claimed.filter((devices) => devices.includes(toBase64(d.deviceSigningPublicKey))).length
    expect(of(old)).toBe(1)
    expect(of(recent)).toBeGreaterThan(1)
  }, 120_000)
})

/** A channel with only its founder. */
async function alone(founder: ContaDeTeste): Promise<string> {
  const channel = moradaDeSala(server.casa)
  await founder.session.createSpaceChannel(channel)
  await ate(() => founder.session.founderOf(channel) === founder.address, "the channel is founded")
  return channel
}
