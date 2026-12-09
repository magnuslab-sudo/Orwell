import {
  EXTENSAO_LIGACAO_DE_CONVITE,
  assinarConvite,
  assinarProva,
  chavesDaLigacao,
  codificarEntrada,
  generateIdentity,
  novoSegredo,
  parseServerName,
  toBase64,
  type Payload,
} from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import {
  addMembers,
  authenticatedDataOfCommit,
  createChannel,
  decodeKeyPackage,
  encryptPayload,
  epochOf,
  generateKeyPackages,
  joinChannel,
  joinChannelExternally,
  publishableGroupInfo,
  receive,
  rotateEpoch,
  type GroupSession,
} from "./group.js"
import { memberAddresses } from "./sender.js"

const HOME = parseServerName("enclave.test")
const CANAL = "!explore-1:enclave.test"

function text(body: string): Payload {
  return { t: "message", id: crypto.randomUUID(), sentAt: 1_700_000_000_000, body, attachments: [], mentions: [], links: [] }
}

function members(session: GroupSession): string[] {
  return [...memberAddresses(session.state.ratchetTree).values()].map(String).sort()
}

async function keyPackage(identity: ReturnType<typeof generateIdentity>) {
  const [generated] = await generateKeyPackages(identity, 1)
  if (!generated) throw new Error("no key package")
  return generated
}

/** A community with a founder and one member, both seated by Welcome: the shape an invite link joins. */
async function community() {
  const founder = generateIdentity(HOME)
  const member = generateIdentity(HOME)
  let founderGroup = await createChannel(founder, CANAL)
  const memberPackage = await keyPackage(member)
  const added = await addMembers(founderGroup, [decodeKeyPackage(memberPackage.wire)])
  founderGroup = added.session
  const memberGroup = await joinChannel(CANAL, added.welcome, memberPackage.publicPackage, memberPackage.privatePackage)
  return { founder, member, founderGroup, memberGroup }
}

/**
 * Spike for the invite link that works with nobody online (plan changes of 08/12, slice L0).
 *
 * The X-Wing suite and our client config already carry the common room's external join.
 * What this pins down for a COMMUNITY: a group whose members came in by Welcome accepts an
 * external commit built from a card; the commit carries the signed invite token in its
 * authenticated data, readable by every receiver before the commit is applied and covered
 * by the joiner's leaf signature; a replay of the same commit is refused; a card from an
 * older epoch makes a commit nobody accepts.
 */
describe("invite link: external commit into a community (spike L0)", () => {
  it("a joiner enters a Welcome-built community by card, carrying the token in the authenticated data", async () => {
    const { founder, member, founderGroup, memberGroup } = await community()
    const joiner = generateIdentity(HOME)
    const card = await publishableGroupInfo(memberGroup)
    const joinerPackage = await keyPackage(joiner)
    const token = linkData(member, joinerPackage, epochOf(memberGroup))
    const entry = await joinChannelExternally(CANAL, card, joinerPackage.publicPackage, joinerPackage.privatePackage, token)
    expect(members(entry.session)).toEqual([founder.address, member.address, joiner.address].sort())

    // Every receiver reads the token before applying, from the commit bytes alone.
    expect(authenticatedDataOfCommit(entry.commit)).toEqual(token)

    const atFounder = await receive(founderGroup, entry.commit)
    const atMember = await receive(memberGroup, entry.commit)
    expect(atFounder.kind).toBe("epoch")
    expect(atMember.kind).toBe("epoch")
    expect(members(atFounder.session)).toEqual(members(entry.session))

    // And the three talk.
    const sent = await encryptPayload(entry.session, text("hello"))
    const read = await receive(atFounder.session, sent.ciphertext)
    expect(read.kind).toBe("payload")

    // A replay of the same commit changes nothing.
    const replay = await receive(atFounder.session, entry.commit)
    expect(replay.kind).toBe("ignored")
    expect(members(replay.session)).toEqual(members(atFounder.session))
  })

  it("the token is covered by the joiner's signature: a changed token fails at every receiver", async () => {
    const { member, memberGroup, founderGroup } = await community()
    const joiner = generateIdentity(HOME)
    const card = await publishableGroupInfo(memberGroup)
    const joinerPackage = await keyPackage(joiner)
    const data = linkData(member, joinerPackage, epochOf(memberGroup))
    const entry = await joinChannelExternally(CANAL, card, joinerPackage.publicPackage, joinerPackage.privatePackage, data)
    const bytes = entry.commit.slice()
    const at = indexOf(bytes, new TextEncoder().encode("comunidade"))
    expect(at).toBeGreaterThan(0)
    bytes[at] = "C".charCodeAt(0)
    const changed = await receive(founderGroup, bytes)
    expect(changed.kind).toBe("ignored")
  })

  it("a card from an older epoch makes a commit that no member accepts", async () => {
    const { founderGroup, memberGroup } = await community()
    const staleCard = await publishableGroupInfo(memberGroup)
    const rotated = await rotateEpoch(founderGroup)
    const memberNow = await receive(memberGroup, rotated.commits[0]!)
    expect(memberNow.kind).toBe("epoch")

    const joiner = generateIdentity(HOME)
    const joinerPackage = await keyPackage(joiner)
    const entry = await joinChannelExternally(CANAL, staleCard, joinerPackage.publicPackage, joinerPackage.privatePackage)
    expect((await receive(rotated.session, entry.commit)).kind).toBe("ignored")
    expect((await receive(memberNow.session, entry.commit)).kind).toBe("ignored")
  })
})

/** Valid link-join data from `signer` (a member) for this joiner at this epoch. */
function linkData(signer: ReturnType<typeof generateIdentity>, joinerPackage: Awaited<ReturnType<typeof keyPackage>>, epoch: bigint): Uint8Array {
  const secret = novoSegredo()
  const keys = chavesDaLigacao(secret)
  const token = assinarConvite(signer, {
    v: 1,
    canal: CANAL,
    linkId: keys.linkId,
    linkPub: toBase64(keys.linkPub),
    por: signer.address,
    em: Date.now(),
    expira: Date.now() + 86_400_000,
    escopo: "comunidade",
  })
  const prova = assinarProva(secret, { canal: CANAL, epoch, folha: joinerPackage.publicPackage.leafNode.signaturePublicKey })
  return codificarEntrada({ v: 1, convite: token, prova: toBase64(prova) })
}

function indexOf(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

/**
 * Layer 1 (L-T07, L-T08, L-T11): the deterministic check every device runs before applying an
 * external commit that carries a link join. Only data every member has the same: the token,
 * the current tree, the epoch, the joiner's leaf. A failure is the same on every device.
 */
describe("invite link: layer 1 in receive", () => {
  async function linkJoin(opts: { signer?: "member" | "stranger"; proofEpochDelta?: bigint; forge?: boolean } = {}) {
    const ctx = await community()
    const signer = opts.signer === "stranger" ? generateIdentity(HOME) : ctx.member
    const secret = novoSegredo()
    const keys = chavesDaLigacao(secret)
    const token = assinarConvite(signer, {
      v: 1,
      canal: CANAL,
      linkId: keys.linkId,
      linkPub: toBase64(keys.linkPub),
      por: signer.address,
      em: Date.now(),
      expira: Date.now() + 86_400_000,
      escopo: "comunidade",
    })
    const joiner = generateIdentity(HOME)
    const joinerPackage = await keyPackage(joiner)
    const card = await publishableGroupInfo(ctx.memberGroup)
    const epoch = epochOf(ctx.memberGroup) + (opts.proofEpochDelta ?? 0n)
    const prova = assinarProva(secret, { canal: CANAL, epoch, folha: joinerPackage.publicPackage.leafNode.signaturePublicKey })
    const forged = opts.forge ? { ...token, as: toBase64(new Uint8Array(64).fill(7)) } : token
    const ad = codificarEntrada({ v: 1, convite: forged, prova: toBase64(prova) })
    const entry = await joinChannelExternally(CANAL, card, joinerPackage.publicPackage, joinerPackage.privatePackage, ad)
    return { ...ctx, joiner, entry, token }
  }

  it("a valid link join is applied by every member, which learn who came in and by which token", async () => {
    const { founderGroup, memberGroup, entry, joiner, token } = await linkJoin()
    for (const group of [founderGroup, memberGroup]) {
      const result = await receive(group, entry.commit)
      expect(result.kind).toBe("epoch")
      if (result.kind !== "epoch") throw new Error("not an epoch")
      expect(result.entradaExterna?.address).toBe(joiner.address)
      expect(result.entradaExterna?.convite?.linkId).toBe(token.linkId)
    }
  })

  it("a well-signed token from a device that is not a member passes layer 1 on every member alike, named for layer 2", async () => {
    const { founderGroup, memberGroup, entry, joiner } = await linkJoin({ signer: "stranger" })
    for (const group of [founderGroup, memberGroup]) {
      const result = await receive(group, entry.commit)
      expect(result.kind).toBe("epoch")
      if (result.kind === "epoch") expect(result.entradaExterna?.address).toBe(joiner.address)
    }
  })

  it("forged token: a changed signature is ignored by every member", async () => {
    const { founderGroup, memberGroup, entry } = await linkJoin({ forge: true })
    expect((await receive(founderGroup, entry.commit)).kind).toBe("ignored")
    expect((await receive(memberGroup, entry.commit)).kind).toBe("ignored")
  })

  it("a proof made for another epoch is ignored by every member", async () => {
    const { founderGroup, memberGroup, entry } = await linkJoin({ proofEpochDelta: 1n })
    expect((await receive(founderGroup, entry.commit)).kind).toBe("ignored")
    expect((await receive(memberGroup, entry.commit)).kind).toBe("ignored")
  })

  it("unreadable link data is ignored; empty data keeps the common room path", async () => {
    const { founderGroup, memberGroup } = await community()
    const card = await publishableGroupInfo(memberGroup)
    const a = await keyPackage(generateIdentity(HOME))
    const garbage = await joinChannelExternally(CANAL, card, a.publicPackage, a.privatePackage, new TextEncoder().encode("{}"))
    expect((await receive(founderGroup, garbage.commit)).kind).toBe("ignored")
    const b = await keyPackage(generateIdentity(HOME))
    const plain = await joinChannelExternally(CANAL, card, b.publicPackage, b.privatePackage)
    const result = await receive(founderGroup, plain.commit)
    expect(result.kind).toBe("epoch")
    if (result.kind === "epoch") expect(result.entradaExterna?.convite).toBeUndefined()
    if (result.kind === "epoch") expect(result.entradaExterna?.address).toBeDefined()
  })

  it("our leaves declare the invite-link capability", async () => {
    const [generated] = await generateKeyPackages(generateIdentity(HOME), 1)
    expect(generated!.publicPackage.leafNode.capabilities.extensions).toContain(EXTENSAO_LIGACAO_DE_CONVITE)
  })
})
