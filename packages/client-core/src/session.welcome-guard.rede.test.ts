import { addMembers, createChannel, declaredEpoch, decodeKeyPackage, epochReached, receive, type GroupSession } from "@enclave/crypto"
import { fromBase64, toBase64, type ChannelId, type Payload } from "@enclave/protocol"
import { afterAll, afterEach, beforeAll, expect, it } from "vitest"
import {
  Cliente,
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * G-2: a Welcome that opens is not a reason to give up the group we hold.
 *
 * A member, someone expelled and the server itself could each build a group with the
 * channel's id, invite one person, and read what that person wrote from then on.
 */
let server: ServidorDeTeste
const open: ContaDeTeste[] = []
const sockets: Cliente[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.fechar()
  desligarContas(open.splice(0))
})
afterAll(async () => server?.fechar())

const text = (body: string): Payload => ({ t: "message", id: `id-${body}-000001`, body, sentAt: Date.now(), mentions: [], attachments: [] })
const reads = (who: ContaDeTeste, channel: string, body: string) => who.session.history(channel).some((e) => e.payload["body"] === body)
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function people(...names: string[]): Promise<ContaDeTeste[]> {
  const accounts = await contasDeTeste(server, names, { salaComum: false })
  open.push(...accounts)
  return accounts
}

/** `who` leaves the app and forges a group with the channel's id, with the victims' real key packages. */
async function forge(who: ContaDeTeste, channel: string, victims: ContaDeTeste[]): Promise<{ socket: Cliente; group: GroupSession; welcome: Uint8Array }> {
  const identity = who.session.loadIdentity()
  who.session.disconnect()
  const socket = await Cliente.ligarComCadeia(server.url, identity)
  sockets.push(socket)
  const packages = []
  for (const victim of victims) {
    socket.enviar({ t: "keypackage.claim", address: victim.address, bundle: true })
    const answer = await socket.proximoDe("keypackage.claimed")
    packages.push(decodeKeyPackage(fromBase64((answer.keyPackage ?? answer.keyPackages![0]!.keyPackage)!)))
  }
  const added = await addMembers(await createChannel(identity, channel as ChannelId), packages)
  return { socket, group: added.session, welcome: added.welcome }
}

/** What the forger reads of the channel with the forged group. */
async function readByForger(forged: GroupSession, channel: string, as: string): Promise<string[]> {
  const bodies: string[] = []
  for (const event of server.enclave.store.backfill(channel, undefined, 500, as)) {
    if (event.kind === "welcome") continue
    const result = await receive(forged, fromBase64(event.ciphertext))
    forged = result.session
    if (result.kind === "payload" && result.payload.t === "message") bodies.push(result.payload.body)
  }
  return bodies
}

it("a hostile server cannot put a third account into a direct conversation", async () => {
  const [ana, rui, mal] = (await people("Ana", "Rui", "Mal")) as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  const direct = await ana.session.openDirect(rui.address)
  await ana.session.send(direct, text("before"))
  await ate(() => reads(rui, direct, "before"), "before", 20_000)

  const { group, welcome } = await forge(mal, direct, [ana, rui])
  for (const who of [ana, rui]) {
    const stored = server.enclave.store.appendEvent({ channel: direct, kind: "welcome", ciphertext: welcome, recipient: who.address }, { refundavel: false })
    expect(stored.ok).toBe(true)
    who.session.disconnect()
    await who.session.connect()
  }
  await ate(() => ana.avisos.includes("welcome-refused") && rui.avisos.includes("welcome-refused"), "both refuse it", 20_000)

  await ana.session.send(direct, text("secret"))
  await ate(() => reads(rui, direct, "secret"), "rui still reads ana", 20_000)
  expect(ana.session.membersOf(direct).map(String).sort()).toEqual([ana.address, rui.address].sort())
  expect(await readByForger(group, direct, ana.address)).toEqual([])
}, 90_000)

it.each(["still in", "expelled"])("a forged group by a member (%s) takes nobody out of a community", async (kind) => {
  const [ana, rui, mal] = (await people("Ana", "Rui", "Mal")) as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  const channel = await canalComTodos(server, ana, [rui, mal])
  await ana.session.send(channel, text("before"))
  await ate(() => reads(rui, channel, "before"), "before", 20_000)
  if (kind === "expelled") {
    await ana.session.expel(channel, mal.address)
    await ate(() => !rui.session.membersOf(channel).map(String).includes(mal.address), "mal is out", 20_000)
  }
  const { group, welcome } = await forge(mal, channel, [rui])
  // By the store, not by the socket: the server may refuse this one day, and this device must hold alone.
  server.enclave.store.appendEvent({ channel, kind: "welcome", ciphertext: welcome, recipient: rui.address }, { refundavel: false })
  rui.session.disconnect()
  await rui.session.connect()
  await ate(() => rui.avisos.includes("welcome-held"), "rui holds it", 20_000)
  await pause(1_000)

  await ana.session.send(channel, text("after"))
  await rui.session.send(channel, text("secret"))
  await ate(() => reads(rui, channel, "after") && reads(ana, channel, "secret"), "both still read each other", 20_000)
  expect(await readByForger(group, channel, rui.address)).toEqual([])
}, 90_000)

/** A frame that says a far epoch, with noise inside. */
function noiseOfEpoch(channel: string, epoch: bigint): Uint8Array {
  const id = new TextEncoder().encode(channel)
  const head = new Uint8Array(4 + 1 + id.length + 8 + 1)
  const view = new DataView(head.buffer)
  view.setUint16(0, 1) // mls10
  view.setUint16(2, 2) // private_message
  head[4] = id.length
  head.set(id, 5)
  view.setBigUint64(5 + id.length, epoch)
  head[5 + id.length + 8] = 1 // application
  const field = (n: number): Uint8Array => Uint8Array.from([n, ...crypto.getRandomValues(new Uint8Array(n))])
  return Uint8Array.from([...head, 0, ...field(28), ...field(60)])
}

it("one frame of noise from a far epoch does not open the door to a forged group", async () => {
  const [ana, rui, mal] = (await people("Ana", "Rui", "Mal")) as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  const channel = await canalComTodos(server, ana, [rui, mal])
  const noise = noiseOfEpoch(channel, 1_000_000n)
  expect(declaredEpoch(noise)).toBe(1_000_000n)
  // What the server cannot check says nothing: another group's name, or a kind it was not sent as.
  expect(epochReached(noise, "application", channel)).toBe(1_000_000n)
  expect(epochReached(noise, "application", `${channel}x`)).toBeUndefined()
  expect(epochReached(noiseOfEpoch(`\uFEFF${channel}`, 7n), "application", channel)).toBeUndefined()
  expect(epochReached(noise, "handshake", channel)).toBeUndefined()
  // The server refuses it, from any client.
  expect(server.enclave.store.appendEvent({ channel, kind: "application", ciphertext: noise }, { refundavel: false })).toMatchObject({ ok: false, reason: "stale-epoch" })
  // Another group's name passes the server, and moves nothing here.
  expect(server.enclave.store.appendEvent({ channel, kind: "application", ciphertext: noiseOfEpoch(`${channel}x`, 1_000_000n) }, { refundavel: false }).ok).toBe(true)
  await ana.session.send(channel, text("first"))
  await ate(() => reads(rui, channel, "first"), "first", 20_000)
  expect(rui.vault.contents.epochsSeen?.[channel]).toBeUndefined()
  // From a server that let it through: what opens after it says that this device is not behind.
  rui.vault.contents.epochsSeen = { [channel]: 1_000_000 }
  await ana.session.send(channel, text("before"))
  await ate(() => reads(rui, channel, "before"), "before", 20_000)
  expect(rui.vault.contents.epochsSeen?.[channel]).toBeUndefined()

  const { group, welcome } = await forge(mal, channel, [rui])
  server.enclave.store.appendEvent({ channel, kind: "welcome", ciphertext: welcome, recipient: rui.address }, { refundavel: false })
  rui.session.disconnect()
  await rui.session.connect()
  await ate(() => rui.avisos.includes("welcome-held"), "rui holds it", 20_000)
  await rui.session.send(channel, text("secret"))
  await ate(() => reads(ana, channel, "secret"), "ana reads rui", 20_000)
  expect(await readByForger(group, channel, rui.address)).toEqual([])
}, 90_000)

it("a member removed and seated again by the same person is back at once", async () => {
  const [ana, rui] = (await people("Ana", "Rui")) as [ContaDeTeste, ContaDeTeste]
  const channel = await canalComTodos(server, ana, [rui])
  await ana.session.send(channel, text("before"))
  await ate(() => reads(rui, channel, "before"), "before", 20_000)
  await ana.session.expel(channel, rui.address)
  await ana.session.invite(channel, rui.address)
  // Said at once: it reaches Rui while his Welcome still opens, and must not be lost to the old group (I-1).
  await ana.session.send(channel, text("back"))
  await ate(() => reads(rui, channel, "back"), "rui reads again", 5_000)
}, 90_000)
