import { generateIdentity, parseServerName, type Payload } from "@enclave/protocol"
import { createCommit, createProposal, encodeGroupState, encodeMlsMessage, makePskIndex, processMessage, acceptAll, decodeMlsMessage, type Proposal } from "ts-mls"
import { protectExternalProposalPublic } from "ts-mls/messageProtectionPublic.js"
import { describe, expect, it } from "vitest"
import { exportarCompacto, importarCompacto } from "./estadoCompacto.js"
import { addMembers, createChannel, encryptPayload, generateKeyPackages, importSession, joinChannel, receive, removeMembers, type GroupSession } from "./group.js"
import { leavesOf, memberAccounts } from "./sender.js"

/** G-1: a proposal on its own never mutes a channel, never breaks a removal and never seats or removes anybody. */
const SERVER = parseServerName("localhost:8448")
const CHANNEL = "!lagar:localhost:8448"

const text = (body: string): Payload => ({ t: "message", id: `id-${body}-0001`, body, sentAt: 1, mentions: [], attachments: [] }) as unknown as Payload

async function three() {
  const people = [generateIdentity(SERVER), generateIdentity(SERVER), generateIdentity(SERVER)] as const
  const [ana, rui, mal] = people
  let anaGroup = await createChannel(ana, CHANNEL)
  const packages = [(await generateKeyPackages(rui, 1))[0]!, (await generateKeyPackages(mal, 1))[0]!]
  const invite = await addMembers(anaGroup, packages.map((p) => p.publicPackage))
  anaGroup = invite.session
  const ruiGroup = await joinChannel(CHANNEL, invite.welcome, packages[0]!.publicPackage, packages[0]!.privatePackage)
  const malGroup = await joinChannel(CHANNEL, invite.welcome, packages[1]!.publicPackage, packages[1]!.privatePackage)
  return { ana, rui, mal, anaGroup, ruiGroup, malGroup }
}

/** A stranger, who only knows the channel id and the epoch, proposes to be added. */
async function strangerProposal(group: GroupSession, valid: boolean): Promise<Uint8Array> {
  const [pack] = await generateKeyPackages(generateIdentity(SERVER), 1)
  const keyPackage = valid ? pack!.publicPackage : { ...pack!.publicPackage, signature: new Uint8Array(64) }
  const { publicMessage } = await protectExternalProposalPublic(
    pack!.privatePackage.signaturePrivateKey,
    group.state.groupContext,
    new Uint8Array(),
    { proposalType: "add", add: { keyPackage } },
    { senderType: "new_member_proposal" },
    group.suite,
  )
  return encodeMlsMessage({ version: "mls10", wireformat: "mls_public_message", publicMessage })
}

async function memberProposal(group: GroupSession, proposal: Proposal, inPublic: boolean): Promise<Uint8Array> {
  return encodeMlsMessage((await createProposal(group.state, inPublic, proposal, group.suite)).message)
}

/** What ts-mls did with it before: the state that sits in a vault today. */
async function poisoned(group: GroupSession, proposal: Uint8Array): Promise<GroupSession> {
  const [message] = decodeMlsMessage(proposal, 0)!
  if (message.wireformat !== "mls_private_message" && message.wireformat !== "mls_public_message") throw new Error("not a proposal")
  const result = await processMessage(message, group.state, makePskIndex(group.state, {}), acceptAll, group.suite)
  return { ...group, state: result.newState }
}

async function sends(from: GroupSession, to: GroupSession, body: string): Promise<void> {
  const sent = await encryptPayload(from, text(body))
  const read = await receive(to, sent.ciphertext)
  expect(read.kind).toBe("payload")
}

describe("a loose proposal", () => {
  const cases = {
    "from a stranger, that cannot apply": async (g: Awaited<ReturnType<typeof three>>) => strangerProposal(g.anaGroup, false),
    "from a stranger, that would seat them": async (g: Awaited<ReturnType<typeof three>>) => strangerProposal(g.anaGroup, true),
    "from a member, encrypted, that would remove the founder": async (g: Awaited<ReturnType<typeof three>>) =>
      memberProposal(g.malGroup, { proposalType: "remove", remove: { removed: leavesOf(g.malGroup.state.ratchetTree, g.ana.address)[0]! } }, false),
    "from a member, in the clear, that would remove the founder": async (g: Awaited<ReturnType<typeof three>>) =>
      memberProposal(g.malGroup, { proposalType: "remove", remove: { removed: leavesOf(g.malGroup.state.ratchetTree, g.ana.address)[0]! } }, true),
  }
  for (const [name, make] of Object.entries(cases)) {
    it(`${name}: is refused, and the state does not change`, async () => {
      const g = await three()
      const proposal = await make(g)
      const seen = await receive(g.anaGroup, proposal)
      expect(seen).toMatchObject({ kind: "ignored", looseProposal: true })
      expect(encodeGroupState(seen.session.state)).toEqual(encodeGroupState(g.anaGroup.state))
      await sends(seen.session, g.ruiGroup, "depois")
      const removal = await removeMembers(seen.session, leavesOf(seen.session.state.ratchetTree, g.mal.address))
      expect([...memberAccounts(removal.session.state.ratchetTree).keys()].sort()).toEqual([g.ana.address, g.rui.address].sort())
    })

    it(`${name}: a vault that already holds it heals when it is read, in both stored forms`, async () => {
      const g = await three()
      const stuck = await poisoned(g.anaGroup, await make(g))
      await expect(encryptPayload(stuck, text("preso"))).rejects.toThrow("unapplied proposals")
      for (const healed of [await importSession(CHANNEL, encodeGroupState(stuck.state)), await importarCompacto(CHANNEL, exportarCompacto(stuck))]) {
        await sends(healed, g.ruiGroup, "curado")
        const removal = await removeMembers(healed, leavesOf(healed.state.ratchetTree, g.mal.address))
        expect([...memberAccounts(removal.session.state.ratchetTree).keys()].sort()).toEqual([g.ana.address, g.rui.address].sort())
        expect((await receive(g.ruiGroup, removal.commits[0]!)).kind).toBe("epoch")
      }
    })
  }

  it("does not stop the next honest frames of the member that sent it", async () => {
    const g = await three()
    const made = await createProposal(g.malGroup.state, false, { proposalType: "remove", remove: { removed: 0 } }, g.malGroup.suite)
    const ana = (await receive(g.anaGroup, encodeMlsMessage(made.message))).session
    const next = await removeMembers({ ...g.malGroup, state: { ...made.newState, unappliedProposals: {} } }, leavesOf(ana.state.ratchetTree, g.rui.address))
    expect((await receive(ana, next.commits[0]!)).kind).toBe("epoch")
  })
})

it("a commit that carries a reinit does not suspend the channel", async () => {
  const g = await three()
  const commit = await createCommit(
    { state: g.malGroup.state, cipherSuite: g.malGroup.suite, pskIndex: makePskIndex(g.malGroup.state, {}) },
    {
      extraProposals: [
        { proposalType: "reinit", reinit: { groupId: new Uint8Array([1]), version: "mls10", cipherSuite: g.malGroup.state.groupContext.cipherSuite, extensions: [] } },
      ],
      ratchetTreeExtension: true,
    },
  )
  const bytes = encodeMlsMessage(commit.commit)
  const ana = await receive(g.anaGroup, bytes)
  const rui = await receive(g.ruiGroup, bytes)
  expect(ana.kind).toBe("epoch")
  await sends(ana.session, rui.session, "segue")
})
