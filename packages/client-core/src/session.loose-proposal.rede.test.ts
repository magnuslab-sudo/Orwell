import { DEFAULT_CIPHERSUITE, generateKeyPackages, loadSuite } from "@enclave/crypto"
import { generateIdentity, type Payload } from "@enclave/protocol"
import { encodeMlsMessage, type GroupContext } from "ts-mls"
import { protectExternalProposalPublic } from "ts-mls/messageProtectionPublic.js"
import { afterAll, afterEach, beforeAll, expect, it } from "vitest"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

import { DatabaseSync } from "node:sqlite"

/**
 * G-1: a proposal stored by the server, signed by nobody anyone knows, muted a channel for good:
 * from then on ts-mls refused every message and every commit with "unapplied proposals".
 *
 * Written straight to the store: a server that refuses it at the door is another test's
 * business. This client must hold alone.
 */
let server: ServidorDeTeste
const open: ContaDeTeste[] = []

beforeAll(async () => {
  server = await levantarServidor()
}, 30_000)
afterEach(() => desligarContas(open.splice(0)))
afterAll(async () => server?.fechar())

/** An event straight into the server's file, past every check of the store. */
function storeRaw(channel: string, ciphertext: Uint8Array): void {
  const db = new DatabaseSync(server.baseDeDados)
  try {
    db.prepare(
      `INSERT INTO events (channel, seq, kind, ciphertext, recipient, received_minute)
       SELECT ?1, coalesce(max(seq), -1) + 1, 'handshake', ?2, NULL, ?3 FROM events WHERE channel = ?1`,
    ).run(channel, ciphertext, Math.floor(Date.now() / 60_000))
  } finally {
    db.close()
  }
}

const text = (id: string, body: string): Payload => ({ t: "message", id, body, sentAt: Date.now(), mentions: [], attachments: [] })
const reads = (who: ContaDeTeste, channel: string, body: string) => who.session.history(channel).some((e) => e.payload["body"] === body)

async function strangerProposal(channel: string, epoch: number): Promise<Uint8Array> {
  const [pack] = await generateKeyPackages(generateIdentity(server.casa), 1)
  const context: GroupContext = {
    version: "mls10",
    cipherSuite: DEFAULT_CIPHERSUITE,
    groupId: new TextEncoder().encode(channel),
    epoch: BigInt(epoch),
    treeHash: new Uint8Array(),
    confirmedTranscriptHash: new Uint8Array(),
    extensions: [],
  }
  const { publicMessage } = await protectExternalProposalPublic(
    pack!.privatePackage.signaturePrivateKey,
    context,
    new Uint8Array(),
    { proposalType: "add", add: { keyPackage: { ...pack!.publicPackage, signature: new Uint8Array(64) } } },
    { senderType: "new_member_proposal" },
    await loadSuite(),
  )
  return encodeMlsMessage({ version: "mls10", wireformat: "mls_public_message", publicMessage })
}

it("a stored proposal from a stranger mutes nobody, stops no removal and is not deafness", async () => {
  const [ana, rui, eva] = (await contasDeTeste(server, ["Ana", "Rui", "Eva"], { salaComum: false })) as [ContaDeTeste, ContaDeTeste, ContaDeTeste]
  open.push(ana, rui, eva)
  const channel = await canalComTodos(server, ana, [rui, eva])
  await ana.session.send(channel, text("before-0000001", "before"))
  await ate(() => reads(rui, channel, "before") && reads(eva, channel, "before"), "before", 20_000)

  const store = server.enclave.store
  for (let i = 0; i < 6; i++) {
    const ciphertext = await strangerProposal(channel, store.epochDoCanal(channel)!)
    expect(store.appendEvent({ channel, kind: "handshake", ciphertext }, { refundavel: false })).toEqual({ ok: false, reason: "loose-proposal" })
    // As a server before 1.4.20 stored it.
    storeRaw(channel, ciphertext)
  }
  for (const who of [ana, rui]) {
    who.session.disconnect()
    await who.session.connect()
  }

  await ana.session.send(channel, text("after-ana-0001", "after ana"))
  await rui.session.send(channel, text("after-rui-0001", "after rui"))
  await ate(() => reads(rui, channel, "after ana") && reads(ana, channel, "after rui"), "both read each other", 20_000)
  expect(ana.session.deafChannels(1)).toEqual([])

  await ana.session.expel(channel, eva.address)
  await ate(() => !rui.session.membersOf(channel).map(String).includes(eva.address), "eva is out for rui", 20_000)
  expect(ana.session.membersOf(channel)).toHaveLength(2)
}, 90_000)
