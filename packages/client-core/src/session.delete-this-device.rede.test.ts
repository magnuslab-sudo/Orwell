import { leavesOf } from "@enclave/crypto"
import { toBase64 } from "@enclave/protocol"
import { DatabaseSync } from "node:sqlite"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * "Erase the account from this device" (M-3).
 *
 * The defect: it left every community, and leaving is an act of the account.
 * The person cleaned an old laptop, and the phone lost every community and
 * every friendship.
 */
let server: ServidorDeTeste
const open: ContaDeTeste[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(open.splice(0)))
afterAll(async () => server?.fechar())

const keyOf = (account: ContaDeTeste): string => toBase64(account.session.identity.deviceSigningPublicKey)
const leaves = (seenBy: ContaDeTeste, channel: string, address: string): number =>
  leavesOf(seenBy.session.groupFor(channel)!.state.ratchetTree, address as never).length

/** Whether the server was asked to forget the whole account (M-4). */
function forgetting(address: string): boolean {
  const db = new DatabaseSync(server.baseDeDados, { readOnly: true })
  const row = db.prepare("SELECT 1 FROM account_deletions WHERE address = ?").get(address)
  db.close()
  return row !== undefined
}

/** Ana with a computer and a phone, in a community with Bruno. Both devices have a seat. */
async function twoDevices(options: { semChaveDaConta?: boolean } = {}): Promise<{ ana: ContaDeTeste; phone: ContaDeTeste; bruno: ContaDeTeste; channel: string }> {
  const [ana, bruno] = await contasDeTeste(server, ["Ana", "Bruno"])
  open.push(ana!, bruno!)
  const channel = await canalComTodos(server, ana!, [bruno!])
  const phone = await emparelharAparelho(ana!, undefined, options)
  open.push(phone)
  await ate(() => phone.session.channels.includes(channel) && leaves(bruno!, channel, ana!.address) === 2, "the phone has a seat", 40_000)
  await ate(() => (phone.vault.contents.aparelhosConhecidos ?? []).length === 2 && (ana!.vault.contents.aparelhosConhecidos ?? []).length === 2, "both know the list", 30_000)
  return { ana: ana!, phone, bruno: bruno!, channel }
}

describe("erasing the account from one device (M-3)", () => {
  it("the other device keeps the community, and takes the leaf of this one out", async () => {
    const { ana, phone, bruno, channel } = await twoDevices()
    const heard: string[] = []
    ana.session.on("status", (status) => heard.push(status.code ?? ""))

    await ana.session.prepareAccountDeletion()
    // Asked twice (the erase after it failed): nothing more to do.
    await ana.session.prepareAccountDeletion()

    // The account is still in use on the phone: the server must not forget it.
    expect(forgetting(ana.address)).toBe(false)
    const list = await phone.session.aparelhosDaConta()
    expect(list?.map((device) => device.deviceKey)).toEqual([keyOf(phone)])
    await ate(() => leaves(bruno, channel, ana.address) === 1, "only the phone keeps a leaf", 40_000)
    expect(bruno.session.membersOf(channel)).toContain(ana.address)
    expect(phone.session.channels).toContain(channel)
    // The interface erases a vault when it hears this; here the erase is already running.
    expect(heard).not.toContain("device-revoked")
  }, 120_000)

  it("offline: nothing changes, and it says the list did not come", async () => {
    const { ana, phone, bruno, channel } = await twoDevices()
    ana.session.disconnect()
    await expect(ana.session.prepareAccountDeletion()).rejects.toThrow()
    expect(ana.session.channels).toContain(channel)
    expect(phone.session.channels).toContain(channel)
    expect(leaves(bruno, channel, ana.address)).toBe(2)
  }, 120_000)

  it("a device without the account key leaves no community either", async () => {
    const { ana, phone, bruno, channel } = await twoDevices({ semChaveDaConta: true })
    await phone.session.prepareAccountDeletion()
    expect(forgetting(ana.address)).toBe(false)
    expect(ana.session.channels).toContain(channel)
    expect(bruno.session.membersOf(channel)).toContain(ana.address)
    // And the only device with the key may not leave the others without it.
    await expect(ana.session.checkAccountDeletion()).rejects.toThrow("device-replace-last-key")
    await expect(ana.session.prepareAccountDeletion()).rejects.toThrow("device-replace-last-key")
    expect(ana.session.channels).toContain(channel)
  }, 120_000)

  it("everywhere: the account leaves the community, and the other device is told to erase", async () => {
    const { ana, phone, bruno, channel } = await twoDevices()
    const removed: boolean[] = []
    phone.session.on("status", (status) => {
      if (status.code === "device-revoked") removed.push(status.removido === true)
    })
    await ana.session.prepareAccountDeletion("everywhere")
    expect(forgetting(ana.address)).toBe(true)
    expect(ana.session.channels).toEqual([])
    await ate(() => removed.length > 0, "the phone is out, with the proof", 20_000)
    expect(removed[0]).toBe(true)
    await ate(() => !bruno.session.membersOf(channel).includes(ana.address), "the account is out of the community", 40_000)
  }, 120_000)

  it("the last device of the account leaves every community, as before", async () => {
    const [ana, bruno] = await contasDeTeste(server, ["Ana", "Bruno"])
    open.push(ana!, bruno!)
    const channel = await canalComTodos(server, ana!, [bruno!])
    await ana!.session.prepareAccountDeletion()
    expect(forgetting(ana!.address)).toBe(true)
    expect(ana!.session.channels).toEqual([])
    // A late try to enter the server's own room (its retry timer) does not bring the account back in.
    await ana!.session.ensureCommonRoom()
    expect(ana!.session.channels).toEqual([])
    await ate(() => !bruno!.session.membersOf(channel).includes(ana!.address), "the account is out", 40_000)
  }, 60_000)
})
