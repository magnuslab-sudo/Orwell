import {
  generateDeviceKey,
  generateIdentity,
  identityFromDeviceCert,
  moradaDeSala,
  signDeviceCert,
  signDeviceManifest,
  toBase64,
  type AccountIdentity,
  type Identity,
  type ServerFrame,
} from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Cliente, levantarServidor, type ServidorDeTeste } from "../testes/cliente-de-teste.js"
import { Gateway } from "./gateway.js"

/**
 * `channel.unsubscribe` speaks for the device that sends it (1.4.17.1).
 *
 * The subscription is the account's. Until 1.4.17 any device deleted it with
 * one frame, and a device sends that frame for reasons of its own: it lost the
 * group, its seat request expired, it moved to the public room. A sibling that
 * still held the group had no seat at its next connection: `no-seat` on every
 * send, "this channel no longer exists here" on the screen. Now the account's
 * row goes only when every device of its manifest has said so.
 */

vi.setConfig({ testTimeout: 30_000 })

let servidor: ServidorDeTeste | undefined
const abertos: Cliente[] = []

afterEach(async () => {
  for (const cliente of abertos.splice(0)) cliente.fechar()
  await servidor?.fechar()
  servidor = undefined
})

async function ligar(identidade: Identity): Promise<Cliente> {
  const cliente = await Cliente.ligarComCadeia((servidor as ServidorDeTeste).url, identidade)
  abertos.push(cliente)
  return cliente
}

function outroAparelho(conta: AccountIdentity): Identity {
  const chave = generateDeviceKey()
  return identityFromDeviceCert({
    address: conta.address,
    accountKey: conta.signingPublicKey,
    deviceSigningPrivateKey: chave.privateKey,
    signature: signDeviceCert(conta.signingPrivateKey, chave.publicKey, conta.address),
  })
}

async function publicar(cliente: Cliente, conta: AccountIdentity, version: number, aparelhos: Identity[], revogar: Identity[] = []): Promise<void> {
  const manifest = signDeviceManifest(conta.signingPrivateKey, {
    address: conta.address,
    version,
    devices: aparelhos.map((aparelho, i) => ({ deviceKey: aparelho.deviceSigningPublicKey, addedAt: i + 1 })),
    signedAt: version,
  })
  cliente.enviar({ t: "manifest.publish", manifest, ...(revogar.length > 0 ? { revoke: revogar.map((a) => toBase64(a.deviceSigningPublicKey)) } : {}) })
  await cliente.proximoDe("manifest.published")
}

async function subscrever(cliente: Cliente, canal: string): Promise<void> {
  cliente.enviar({ t: "channel.subscribe", channels: [canal] })
  await cliente.ateAoPong()
}

async function largar(cliente: Cliente, canal: string): Promise<void> {
  cliente.enviar({ t: "channel.unsubscribe", channels: [canal] })
  await cliente.ateAoPong()
}

let refs = 0
/** An application frame into the channel: the echo, or the refusal. */
async function escrever(cliente: Cliente, canal: string): Promise<ServerFrame> {
  const ref = `u${++refs}`
  cliente.enviar({ t: "channel.send", channel: canal, kind: "application", ciphertext: toBase64(randomBytes(48)), ref })
  for (let i = 0; i < 50; i++) {
    const frame = await cliente.proximo()
    if (frame.t === "channel.rejected" && frame.channel === canal) return frame
    if (frame.t === "channel.event" && frame.ref === ref) return frame
    if (frame.t === "error" && frame.code === "timeout") break
  }
  throw new Error("no answer to channel.send")
}

describe("channel.unsubscribe from one device of an account", () => {
  it("leaves the account's seat while a sibling has not said the same: the sibling reconnects and still writes", async () => {
    servidor = await levantarServidor()
    const s = servidor
    const computador = generateIdentity(s.casa)
    const telemovel = outroAparelho(computador)
    const subscrito = (canal: string): boolean => s.enclave.store.isSubscribed(canal, computador.address)

    const c = await ligar(computador)
    await publicar(c, computador, 1, [computador, telemovel])
    const canal = moradaDeSala(s.casa)
    await subscrever(c, canal)
    expect((await escrever(c, canal)).t).toBe("channel.event")

    // The phone, with no group there, stops following the channel.
    const t = await ligar(telemovel)
    await subscrever(t, canal)
    await largar(t, canal)
    expect(subscrito(canal)).toBe(true)

    // The computer comes back on a new connection: the seat is the account's, and it is still there.
    c.fechar()
    const c2 = await ligar(computador)
    await subscrever(c2, canal)
    expect((await escrever(c2, canal)).t).toBe("channel.event")

    // The phone says it again: still one device, however many times.
    await largar(t, canal)
    expect(subscrito(canal)).toBe(true)

    // When the computer says it too, the account has left.
    await largar(c2, canal)
    expect(subscrito(canal)).toBe(false)
    expect(await escrever(c2, canal)).toMatchObject({ t: "channel.rejected", reason: "no-seat" })
  })

  it("a device that subscribes again takes back what it said", async () => {
    servidor = await levantarServidor()
    const s = servidor
    const computador = generateIdentity(s.casa)
    const telemovel = outroAparelho(computador)
    const c = await ligar(computador)
    await publicar(c, computador, 1, [computador, telemovel])
    const canal = moradaDeSala(s.casa)
    await subscrever(c, canal)
    const t = await ligar(telemovel)
    await subscrever(t, canal)

    await largar(t, canal)
    await subscrever(t, canal)
    await largar(c, canal)
    expect(s.enclave.store.isSubscribed(canal, computador.address)).toBe(true)
    await largar(t, canal)
    expect(s.enclave.store.isSubscribed(canal, computador.address)).toBe(false)
  })

  it("a revoked device is not waited for, and an account with one device leaves at once", async () => {
    servidor = await levantarServidor()
    const s = servidor
    const computador = generateIdentity(s.casa)
    const telemovel = outroAparelho(computador)
    const antigo = outroAparelho(computador)
    const c = await ligar(computador)
    await publicar(c, computador, 1, [computador, telemovel, antigo])
    const canal = moradaDeSala(s.casa)
    await subscrever(c, canal)
    const t = await ligar(telemovel)
    await subscrever(t, canal)

    await largar(c, canal)
    await largar(t, canal)
    // The third device has said nothing.
    expect(s.enclave.store.isSubscribed(canal, computador.address)).toBe(true)
    // The account revokes it: the two that are left have both said so.
    await publicar(c, computador, 2, [computador, telemovel], [antigo])
    expect(s.enclave.store.isSubscribed(canal, computador.address)).toBe(false)

    // One device, no manifest: as before.
    const sozinha = generateIdentity(s.casa)
    const z = await ligar(sozinha)
    const outro = moradaDeSala(s.casa)
    await subscrever(z, outro)
    expect(s.enclave.store.isSubscribed(outro, sozinha.address)).toBe(true)
    await largar(z, outro)
    expect(s.enclave.store.isSubscribed(outro, sozinha.address)).toBe(false)
  })
})

describe("an account that left while one of its devices is off (B-8)", () => {
  async function two(): Promise<{ c: Cliente; phone: Identity; address: string; canal: string; subscribed: () => boolean; sql: (text: string, ...values: (string | number | Uint8Array)[]) => void }> {
    servidor = await levantarServidor()
    const s = servidor
    const computer = generateIdentity(s.casa)
    const phone = outroAparelho(computer)
    const c = await ligar(computer)
    await publicar(c, computer, 1, [computer, phone])
    const canal = moradaDeSala(s.casa)
    await subscrever(c, canal)
    const t = await ligar(phone)
    await subscrever(t, canal)
    t.fechar()
    return {
      c,
      phone,
      address: computer.address,
      canal,
      subscribed: () => s.enclave.store.isSubscribed(canal, computer.address),
      sql: (text, ...values) => {
        const db = new DatabaseSync(s.baseDeDados)
        db.prepare(text).run(...values)
        db.close()
      },
    }
  }

  it("the person chose to leave: the account leaves at once", async () => {
    const { c, canal, subscribed } = await two()
    c.enviar({ t: "channel.unsubscribe", channels: [canal], account: true })
    await c.ateAoPong()
    expect(subscribed()).toBe(false)
  })

  it("a device with no login for 30 days is not waited for, also when the 30 days pass later", async () => {
    const { c, phone, address, canal, subscribed, sql } = await two()
    const today = Math.floor(Date.now() / 86_400_000)
    const lastSeen = (day: number): void => sql("UPDATE devices SET last_seen_day = ? WHERE address = ? AND device_key = ?", day, address, phone.deviceSigningPublicKey)
    lastSeen(today - 30)
    await largar(c, canal)
    expect(subscribed()).toBe(true)
    const { store } = (servidor as ServidorDeTeste).enclave
    expect(store.settleLeavers()).toBe(0)
    lastSeen(today - 31)
    expect(store.settleLeavers()).toBe(1)
    expect(subscribed()).toBe(false)

    await subscrever(c, canal)
    expect(subscribed()).toBe(true)
    await largar(c, canal)
    expect(subscribed()).toBe(false)
  })

  it("a device outside the manifest does not speak for the account, whatever it says", async () => {
    const { address, canal, subscribed } = await two()
    ;(servidor as ServidorDeTeste).enclave.store.unsubscribeDeviceFrom([canal], address, generateDeviceKey().publicKey, true)
    expect(subscribed()).toBe(true)
  })
})

describe("the cost of a channel.unsubscribe (B-4)", () => {
  const rows = (): { left: number; followed: number } => {
    const db = new DatabaseSync((servidor as ServidorDeTeste).baseDeDados, { readOnly: true })
    const count = (table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
    const result = { left: count("canal_saidas"), followed: count("subscriptions") }
    db.close()
    return result
  }

  it("512 made-up channels write nothing, and a followed one still leaves", async () => {
    servidor = await levantarServidor()
    const ana = await ligar(generateIdentity(servidor.casa))
    const mine = moradaDeSala(servidor.casa)
    await subscrever(ana, mine)
    const madeUp = Array.from({ length: 511 }, () => moradaDeSala((servidor as ServidorDeTeste).casa))
    const before = rows()
    ana.enviar({ t: "channel.unsubscribe", channels: madeUp })
    await ana.ateAoPong()
    expect(rows()).toEqual(before)
    ana.enviar({ t: "channel.unsubscribe", channels: [...madeUp, mine] })
    await ana.ateAoPong()
    expect(rows()).toEqual({ left: before.left + 1, followed: before.followed - 1 })
  })

  it("past the cap the frame does not reach the database, and the connection stops hearing the channel all the same", async () => {
    servidor = await levantarServidor()
    const ana = await ligar(generateIdentity(servidor.casa))
    const mine = moradaDeSala(servidor.casa)
    await subscrever(ana, mine)
    const before = rows()
    for (let i = 0; i < Gateway.RESUBSCRICOES_POR_MINUTO; i++) ana.enviar({ t: "channel.unsubscribe", channels: [] })
    ana.enviar({ t: "channel.unsubscribe", channels: [mine] })
    await ana.ateAoPong()
    expect(rows()).toEqual(before)
  })
})
