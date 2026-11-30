import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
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
 * One edit of the profile goes out once per channel, from the device that made
 * it (Release 1, P3), against a real server.
 *
 * Every device of the account republished on adopting the newer profile from a
 * sibling: one edit cost devices times channels. With 4 devices and 112 channels,
 * 448 whole profiles of ~86 KB for one change of status. Now a sibling that hears
 * the profile of its own account in a channel records that channel as published,
 * and only the editing device publishes.
 *
 * Fewer channels than the evidence: the real server caps the rooms and
 * subscriptions an account opens per minute, and the ratio is what is measured.
 */

let servidor: ServidorDeTeste
const abertas: ContaDeTeste[] = []
beforeAll(async () => {
  servidor = await levantarServidor()
}, 30_000)
afterAll(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
})

const PORTRAIT_BYTES = 30_000
const portrait = (): string => `data:image/png;base64,${Buffer.from(randomBytes(PORTRAIT_BYTES)).toString("base64")}`

/** Whole profiles (events bigger than the portrait) in `channel` after `since`. */
function wholeProfiles(channel: string, since: number): number {
  const base = new DatabaseSync(servidor.baseDeDados, { readOnly: true })
  try {
    const rows = base
      .prepare("SELECT length(ciphertext) AS bytes FROM events WHERE channel = ? AND kind = 'application' AND seq > ?")
      .all(channel, since) as { bytes: number }[]
    return rows.filter(({ bytes }) => bytes > (PORTRAIT_BYTES * 4) / 3).length
  } finally {
    base.close()
  }
}

function lastSeq(channel: string): number {
  const base = new DatabaseSync(servidor.baseDeDados, { readOnly: true })
  try {
    return (base.prepare("SELECT coalesce(max(seq), 0) AS seq FROM events WHERE channel = ?").get(channel) as { seq: number }).seq
  } finally {
    base.close()
  }
}

describe("one profile edit on an account with four devices (P3)", () => {
  it("goes out once per channel, not once per device", async () => {
    const ROOMS = 6
    const [owner, eva] = await contasDeTeste(servidor, ["Owner", "Eva"], { salaComum: false })
    abertas.push(owner!, eva!)
    await owner!.session.updateProfile({ displayName: "Owner", donations: [], avatarDataUrl: portrait() })
    await owner!.session.publicarPerfilPendente()
    const devices: ContaDeTeste[] = [owner!]
    for (const name of ["laptop", "tablet", "phone"]) {
      const device = await emparelharAparelho(owner!, `Owner (${name})`)
      abertas.push(device)
      devices.push(device)
    }
    const rooms: string[] = []
    for (let i = 0; i < ROOMS; i++) rooms.push(await canalComTodos(servidor, owner!, [eva!]))
    await ate(
      () => devices.every((device) => rooms.every((room) => device.session.channels.includes(room))),
      "every device in every room",
      180_000,
      250,
    )
    // Every device has the current version out, or heard it, in every room.
    const before = owner!.session.profile.updatedAt
    await ate(() => devices.every((device) => device.session.profile.updatedAt === before), "every device on the same profile", 60_000)
    await new Promise((resolve) => setTimeout(resolve, 8_000))

    const marks = rooms.map(lastSeq)
    // The phone edits the status.
    const editor = devices[3]!
    await editor.session.updateProfile({ ...editor.session.profile, statusText: "away" })
    await editor.session.publicarPerfilPendente()
    const version = editor.session.profile.updatedAt
    await ate(() => devices.every((device) => device.session.profile.updatedAt === version), "every device adopts the edit", 60_000)
    await ate(
      () => eva!.vault.contents.directory[owner!.address]?.payload["updatedAt"] === version,
      "Eva gets the edit",
      60_000,
    )
    // Time for a sibling that would republish to do it.
    await new Promise((resolve) => setTimeout(resolve, 8_000))
    const perRoom = rooms.map((room, i) => wholeProfiles(room, marks[i]!))
    console.log(`one edit, four devices: whole profiles per room ${JSON.stringify(perRoom)}`)
    expect(perRoom).toEqual(rooms.map(() => 1))
    // And every sibling knows the edit is out there.
    for (const device of devices) {
      expect(rooms.filter((room) => device.vault.contents.publishedProfileAt[room] !== version)).toEqual([])
    }
  }, 400_000)
})
