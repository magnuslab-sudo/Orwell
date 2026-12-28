import {
  decodeDeviceCredential,
  decodePayload,
  EXTENSAO_PERMISSOES,
  EXTENSAO_SALAS_PRIVADAS,
  EXTENSAO_RETRATO,
  encodeDeviceCredential,
  encodePayload,
  fromBase64,
  lerEntrada,
  verificarConviteSincrono,
  verificarProva,
  verifyDeviceChain,
  type ConviteAssinado,
  type DeviceCredential,
  type Identity,
  type Payload,
  type UserAddress,
} from "@enclave/protocol"
import {
  acceptAll,
  createApplicationMessage,
  createCommit,
  createGroup,
  createGroupInfoWithExternalPubAndRatchetTree,
  decodeGroupState,
  decodeMlsMessage,
  defaultLifetime,
  emptyPskIndex,
  encodeGroupState,
  encodeMlsMessage,
  generateKeyPackageWithKey,
  joinGroupExternal,
  joinGroupWithExtensions,
  makePskIndex,
  processMessage,
  type CiphersuiteImpl,
  type ClientState,
  type Credential,
  type Extension,
  type KeyPackage,
  type MLSMessage,
  type PrivateKeyPackage,
  type Proposal,
  type PublicMessage,
  type Welcome,
} from "ts-mls"
import type { FramedContent } from "ts-mls"
import { unprotectPrivateMessage } from "ts-mls/messageProtection.js"
import { unprotectPublicMessage } from "ts-mls/messageProtectionPublic.js"
import {
  accountKeyAtLeaf,
  addressAtLeaf,
  deviceKeyAtLeaf,
  leafIndexOf,
  leavesOf,
  openApplicationMessage,
} from "./sender.js"
import { decryptGroupInfo, decryptGroupSecrets } from "ts-mls/welcome.js"
import { makeKeyPackageRef } from "ts-mls/keyPackage.js"
import { isLooseProposal, unblocked } from "./looseProposals.js"
import { DEFAULT_CIPHERSUITE, ENCLAVE_LEAF_EXTENSIONS, enclaveCapabilities, enclaveClientConfig, loadSuite } from "./suite.js"

/**
 * One channel == one MLS group.
 *
 * Sharing a single group across a whole space would be cheaper, but it would
 * mean a member of #general holds the keys to #moderators. Per-channel groups
 * make "who can read this" a cryptographic fact rather than a server-side ACL
 * that a compromised server can rewrite.
 */

export interface GroupSession {
  readonly channel: string
  state: ClientState
  readonly suite: CiphersuiteImpl
}

/**
 * The leaf credential: the whole chain, not the address as text.
 *
 * It used to hold only the address, and the validator recomputed the digest
 * against the key that signed the leaf. Now it carries the chain (address, account key,
 * device key, account signature) because the leaf is now signed by the device and
 * the address must stay the digest of the account key. It travels here, not in a separate
 * payload, because the leaf is the only state that all members already share and already
 * validate: a member who joins mid-way receives the whole tree and validates each leaf,
 * without having seen anything happen.
 */
function credentialFor(identity: Identity): Credential {
  return { credentialType: "basic", identity: encodeDeviceCredential(identity.credential) }
}

/**
 * MLS wants its own signature keypair per leaf. It is the DEVICE key that signs it:
 * a leaf is a machine, and it is the machine that gets revoked when it is lost. The
 * binding to the address is not lost: it goes in the credential, in
 * `credentialFor`, and `addressBindingAuthService` verifies it link by link.
 */
function signatureKeyPair(identity: Identity): { signKey: Uint8Array; publicKey: Uint8Array } {
  return { signKey: identity.deviceSigningPrivateKey, publicKey: identity.deviceSigningPublicKey }
}

export interface GeneratedKeyPackage {
  publicPackage: KeyPackage
  privatePackage: PrivateKeyPackage
  /** Serialised form to hand to the homeserver for others to claim. */
  wire: Uint8Array
}

/**
 * KeyPackages are single-use by design: reusing one across two joins re-derives
 * the same init secret and destroys forward secrecy for both. The client keeps a
 * pool topped up and the server hands each out exactly once.
 */
export async function generateKeyPackages(identity: Identity, count: number): Promise<GeneratedKeyPackage[]> {
  const suite = await loadSuite()
  const results: GeneratedKeyPackage[] = []
  for (let i = 0; i < count; i++) {
    const generated = await generateKeyPackageWithKey(
      credentialFor(identity),
      enclaveCapabilities(),
      defaultLifetime,
      [],
      signatureKeyPair(identity),
      suite,
    )
    results.push({
      publicPackage: generated.publicPackage,
      privatePackage: generated.privatePackage,
      wire: encodeMlsMessage({ version: "mls10", wireformat: "mls_key_package", keyPackage: generated.publicPackage }),
    })
  }
  return results
}

/** Create a brand-new channel with only ourselves in it. */
export async function createChannel(identity: Identity, channel: string): Promise<GroupSession> {
  const suite = await loadSuite()
  const [seed] = await generateKeyPackages(identity, 1)
  if (!seed) throw new Error("failed to generate the founding key package")

  const state = await createGroup(
    new TextEncoder().encode(channel),
    seed.publicPackage,
    seed.privatePackage,
    [],
    suite,
    enclaveClientConfig(),
  )
  return { channel, state, suite }
}

export interface AddMembersResult {
  session: GroupSession
  /** Broadcast to the channel: everyone applies it to reach the new epoch. */
  commit: Uint8Array
  /** Send only to the joining members. */
  welcome: Uint8Array
}

function requireXWingKeyPackage(keyPackage: KeyPackage): void {
  if (
    keyPackage.cipherSuite !== DEFAULT_CIPHERSUITE ||
    !keyPackage.leafNode.capabilities.ciphersuites.includes(DEFAULT_CIPHERSUITE)
  ) {
    throw new Error("MLS key package must use and advertise X-Wing")
  }
}

/**
 * Add members and advance the epoch.
 *
 * The commit rekeys the group, which is what gives post-compromise security: a
 * device compromised before this commit cannot read anything after it.
 */
export async function addMembers(
  session: GroupSession,
  keyPackages: KeyPackage[],
  opcoes: { retrato?: Uint8Array } = {},
): Promise<AddMembersResult> {
  keyPackages.forEach(requireXWingKeyPackage)
  const proposals: Proposal[] = keyPackages.map((keyPackage) => ({ proposalType: "add", add: { keyPackage } }))

  /*
    The channel snapshot (phase 1 of 1.1) goes in the `GroupInfo` of the Welcome, which only
    the joiner decrypts (RFC 9420 §12.4.3.1). It does not go in the group context: there it would
    be state for everyone, and a 1.0.x client's `joinGroup` would reject a Welcome
    with a context extension that its leaf does not declare. In the `GroupInfo`,
    that client silently discards it.
  */
  const groupInfoExtensions: Extension[] = opcoes.retrato ? [{ extensionType: EXTENSAO_RETRATO, extensionData: opcoes.retrato }] : []
  const result = await createCommit(
    { state: session.state, cipherSuite: session.suite, pskIndex: makePskIndex(session.state, {}) },
    { extraProposals: proposals, ratchetTreeExtension: true, groupInfoExtensions },
  )
  if (!result.welcome) throw new Error("commit added members but produced no welcome")

  return {
    session: { ...session, state: result.newState },
    commit: encodeMlsMessage(result.commit),
    welcome: encodeMlsMessage({ version: "mls10", wireformat: "mls_welcome", welcome: result.welcome }),
  }
}

export interface RemoveMembersResult {
  session: GroupSession
  /**
   * Broadcast ALL of these, in order.
   *
   * A removal is now a single commit, but the shape stays a list: the broadcaster
   * does not need to know how many there are, and a future operation that needs
   * two does not force changes to the code that carries it.
   */
  commits: Uint8Array[]
}

/**
 * Remove members and advance the epoch.
 *
 * After this commit the removed member holds keys for past epochs only. That is
 * the honest guarantee: a ban stops future reads, it does not retroactively
 * unsend what they already have.
 *
 * A single commit, and that is the whole point of this function.
 *
 * A commit that removes somebody MUST carry an UpdatePath (RFC 9420 §12.4, with
 * the table in §12.1 marking `remove` as *path required*). That path is what
 * denies the removed member the next epoch: the secrets are encrypted to the tree
 * resolution, which no longer includes their leaf. Without a path, the commit secret is zero, the
 * secret of the new epoch derives from the old one, and the old one is exactly what the
 * removed member has.
 *
 * `ts-mls` 1.6.2 only required a path from TWO removals onwards (an off-by-one error in
 * `clientState.js`: `Object.values(grouped.remove).length > 1`), so a
 * single removal, which covers every kick and every unfriend, went out
 * without a path. It is fixed in `patches/ts-mls+1.6.2.patch`, which explains
 * why the version was not bumped.
 *
 * The earlier fix (remove without a path, then advance the epoch) closed
 * the end but left the middle open: the intermediate epoch derived from the previous one, which
 * the removed member has, so any third party encrypting there delivered the
 * message to them. The server only had to deliver the first commit and hold back the second, and
 * there was no symptom at all: the stuck members decrypted perfectly. See the prefix
 * test in `group.test.ts`.
 */
export async function removeMembers(session: GroupSession, leafIndices: number[]): Promise<RemoveMembersResult> {
  const proposals: Proposal[] = leafIndices.map((removed) => ({ proposalType: "remove", remove: { removed } }))

  const result = await createCommit(
    { state: session.state, cipherSuite: session.suite, pskIndex: makePskIndex(session.state, {}) },
    { extraProposals: proposals, ratchetTreeExtension: true },
  )
  if (!rotatedOwnLeafKey(session.state, result.newState)) {
    // The commit comes out encrypted, so the path is not readable from outside, but it
    // leaves a mark in our own state: only a committer that creates an UpdatePath replaces
    // its leaf's private key. It is the proof we have, and it guards against a
    // patch lost in a botched `npm install`: better for the kick to fail
    // visibly than to go out without a path and lie to whoever pressed the button.
    throw new Error("remoção sem UpdatePath: o remendo em patches/ts-mls+1.6.2.patch não está aplicado")
  }
  return { session: { ...session, state: result.newState }, commits: [encodeMlsMessage(result.commit)] }
}

/** Whether a commit renewed our leaf's private key. See `removeMembers`. */
function rotatedOwnLeafKey(before: ClientState, after: ClientState): boolean {
  const ownNode = after.privatePath.leafIndex * 2
  const antes = before.privatePath.privateKeys[ownNode]
  const depois = after.privatePath.privateKeys[ownNode]
  if (!depois) return false
  if (!antes) return true
  return antes.length !== depois.length || antes.some((byte, i) => byte !== depois[i])
}

/**
 * Rekey without changing membership.
 *
 * Run periodically and after any suspected compromise. It is the only mechanism
 * that heals a group whose member's device was silently read: past keys stop
 * working from the next epoch on.
 */
export async function rotateEpoch(session: GroupSession): Promise<RemoveMembersResult> {
  const result = await createCommit(
    { state: session.state, cipherSuite: session.suite, pskIndex: makePskIndex(session.state, {}) },
    { ratchetTreeExtension: true },
  )
  // A commit with no proposals always carries an UpdatePath. It is the only form the
  // library guarantees, and that is why `removeMembers` relies on it.
  return { session: { ...session, state: result.newState }, commits: [encodeMlsMessage(result.commit)] }
}

/**
 * Whether this device's own leaf says less than this client declares (`ENCLAVE_LEAF_EXTENSIONS`):
 * an older version wrote it. `false` when this device has no leaf here (it was removed).
 */
export function ownLeafIsStale(session: GroupSession): boolean {
  const node = session.state.ratchetTree[session.state.privatePath.leafIndex * 2]
  if (node?.nodeType !== "leaf") return false
  const declared = node.leaf.capabilities.extensions
  return ENCLAVE_LEAF_EXTENSIONS.some((type) => !declared.includes(type))
}

/**
 * A commit that writes this device's leaf again with what this client declares NOW.
 *
 * A leaf says what the client that wrote it could do, and every later commit copies
 * the capabilities of the leaf it replaces (ts-mls `createUpdatePath`). So a device that
 * joined on an older version, or was seated from a key package an older version
 * published, stayed "old" in the tree after it updated, with no end, and every check that
 * reads the leaf (`leafDeclares`) refused it: Error 384 for a founder alone on the newest
 * version. The UpdatePath leaf is built from the leaf in the tree it is given; here that
 * tree is a copy whose own leaf already carries the current capabilities. Nothing else of
 * the old leaf enters the commit: the receivers replace it with the signed one in the path.
 * The session given is not changed.
 */
export async function renewOwnLeaf(session: GroupSession): Promise<RemoveMembersResult> {
  const index = session.state.privatePath.leafIndex * 2
  const node = session.state.ratchetTree[index]
  if (node?.nodeType !== "leaf") throw new Error("this device has no leaf in this group")
  const tree = session.state.ratchetTree.slice()
  tree[index] = { nodeType: "leaf", leaf: { ...node.leaf, capabilities: enclaveCapabilities() } }
  const state = { ...session.state, ratchetTree: tree }
  const result = await createCommit({ state, cipherSuite: session.suite, pskIndex: makePskIndex(state, {}) }, { ratchetTreeExtension: true })
  return { session: { ...session, state: result.newState }, commits: [encodeMlsMessage(result.commit)] }
}

/** Join a channel from a Welcome produced by an existing member. */
export async function joinChannel(
  channel: string,
  welcomeBytes: Uint8Array,
  keyPackage: KeyPackage,
  privatePackage: PrivateKeyPackage,
): Promise<GroupSession> {
  return (await joinChannelComExtensoes(channel, welcomeBytes, keyPackage, privatePackage)).session
}

export interface EntradaPorWelcome {
  session: GroupSession
  /** The extensions of the `GroupInfo` in the Welcome. See `retratoDasExtensoes`. */
  extensoes: Extension[]
  /**
   * Who invited: the leaf that signed the `GroupInfo`, whose signature and credential the
   * join verified (1.4.20, G-2). The core asks it before a Welcome replaces a group it holds.
   */
  signer: WelcomeSigner
}

export interface WelcomeSigner {
  address: UserAddress
  deviceKey: Uint8Array
}

/**
 * Join via Welcome and keep the `GroupInfo` extensions, which carry the
 * channel snapshot (phase 1 of 1.1).
 *
 * `joinGroupWithExtensions` is the same path as `joinGroup` (ts-mls 1.6.2's `joinGroup`
 * calls it and discards the second half): the same tree validation, with the patch from
 * `patches/ts-mls+1.6.2.patch` (RFC 9420 §12.4.3.1), the same credential, the same
 * `GroupInfo` signature and the same confirmation tag. Proved in `group.unmerged.test.ts`.
 */
export async function joinChannelComExtensoes(
  channel: string,
  welcomeBytes: Uint8Array,
  keyPackage: KeyPackage,
  privatePackage: PrivateKeyPackage,
): Promise<EntradaPorWelcome> {
  const suite = await loadSuite()
  const decoded = decodeMlsMessage(welcomeBytes, 0)
  if (!decoded) throw new Error("welcome message is malformed")

  const [message] = decoded
  if (message.wireformat !== "mls_welcome") throw new Error(`expected a welcome, got ${message.wireformat}`)

  const [state, extensoes] = await joinGroupWithExtensions(
    message.welcome,
    keyPackage,
    privatePackage,
    emptyPskIndex,
    suite,
    undefined,
    undefined,
    enclaveClientConfig(),
  )
  // The invited group must be THIS channel, as in `joinChannelExternally`: the server says which
  // channel a Welcome is for, and could hand us the invitation to one as the invitation to another.
  const { groupId } = state.groupContext
  if (!namesChannel(groupId, channel)) throw new Error(`the welcome is for ${new TextDecoder().decode(groupId)}, not ${channel}`)
  const signer = await signerOfWelcome(message.welcome, state, keyPackage, privatePackage, suite)
  return { session: { channel, state, suite }, extensoes, signer }
}

/**
 * The leaf that signed a Welcome's `GroupInfo`.
 *
 * ts-mls checks that signature and then throws the leaf index away, as it does with the
 * sender of a message (see `sender.ts`). So the `GroupInfo` is opened once more, after the
 * join accepted it: nothing here decides whether the Welcome is valid.
 */
async function signerOfWelcome(
  welcome: Welcome,
  state: ClientState,
  keyPackage: KeyPackage,
  privatePackage: PrivateKeyPackage,
  suite: CiphersuiteImpl,
): Promise<WelcomeSigner> {
  const initKey = await suite.hpke.importPrivateKey(privatePackage.initPrivateKey)
  const secrets = await decryptGroupSecrets(initKey, await makeKeyPackageRef(keyPackage, suite.hash), welcome, suite.hpke)
  // No PSK: `emptyPskIndex` above refuses a Welcome that names one, and the secret of none is zeroes (RFC 9420 §8.4).
  const info = secrets && (await decryptGroupInfo(welcome, secrets.joinerSecret, new Uint8Array(suite.kdf.size), suite))
  const address = info && addressAtLeaf(state.ratchetTree, info.signer)
  const deviceKey = info && deviceKeyAtLeaf(state.ratchetTree, info.signer)
  if (!address || !deviceKey) throw new Error("the welcome does not say who signed it")
  return { address, deviceKey }
}

/** The snapshot bytes in the extensions of a Welcome, or `null` if there are none (Welcome from a 1.0.x client). */
export function retratoDasExtensoes(extensoes: readonly Extension[]): Uint8Array | null {
  const retrato = extensoes.find((extensao) => extensao.extensionType === EXTENSAO_RETRATO)
  return retrato ? retrato.extensionData : null
}

/** Whether the leaf of this key package reads the snapshot from the Welcome (declares `EXTENSAO_RETRATO`). */
export function declaraRetrato(keyPackage: KeyPackage): boolean {
  return keyPackage.leafNode.capabilities.extensions.includes(EXTENSAO_RETRATO)
}

/** Whether the leaf of this key package reads the 1.2 permission model (declares `EXTENSAO_PERMISSOES`). */
export function declaraPermissoes(keyPackage: KeyPackage): boolean {
  return keyPackage.leafNode.capabilities.extensions.includes(EXTENSAO_PERMISSOES)
}

/**
 * Whether the leaf of this key package may be seated in a private room's child
 * group (1.4.0, declares `EXTENSAO_SALAS_PRIVADAS`). A leaf that does not is
 * never added to a child: it would meet payload kinds it does not know.
 */
export function declaraSalasPrivadas(keyPackage: KeyPackage): boolean {
  return keyPackage.leafNode.capabilities.extensions.includes(EXTENSAO_SALAS_PRIVADAS)
}

/**
 * The entry card of a channel: whoever has it can join on their own.
 *
 * It is a `GroupInfo` with two things inside: the external init public key
 * (`external_pub`) and the whole tree. With them, a newcomer builds a
 * commit that adds itself and joins the group without an invite, without a Welcome,
 * and without waiting for anyone. It is the mechanism from RFC 9420 §12.4.3.2, and it
 * exists for exactly the case we had to solve here: a public room where someone who signs up
 * in the middle of the night cannot be left out just because no one is awake to open the door.
 *
 * **This is a door key, and we treat it as one.** Publishing the card of a private
 * channel would open it to anyone who got hold of it: there is no invite to validate,
 * the newcomer adds itself. So the card is only published for the channel the server announces as public,
 * the server only stores and delivers it for that channel, and each of those guards is
 * written on its own side.
 *
 * What the card reveals to a reader: who the members are and the public keys
 * of their leaves. On a channel open to any account on the server, that is little more than what
 * subscriptions already say. What it does NOT reveal is a single word of what was said inside:
 * the application keys do not live in the `GroupInfo`, and a member who joins by this door
 * starts reading the moment they join, exactly like one who joins via Welcome.
 *
 * It is valid for one epoch only. As soon as the channel advances, this card stops working
 * and a join with it is rejected. That is why whoever joins publishes the next one right away.
 */
export async function publishableGroupInfo(session: GroupSession): Promise<Uint8Array> {
  const info = await createGroupInfoWithExternalPubAndRatchetTree(session.state, [], session.suite)
  return encodeMlsMessage({ version: "mls10", wireformat: "mls_group_info", groupInfo: info })
}

export interface ExternalJoinResult {
  session: GroupSession
  /**
   * Broadcast on the channel, like any other commit.
   *
   * It goes as `mls_public_message`, not private, because its signer is not
   * yet a member: it has no epoch keys to encrypt it with. It is the only message
   * in this product that goes in the clear, and what it contains is what the
   * tree will show to all members anyway.
   */
  commit: Uint8Array
  /**
   * Whether this join also removed our old leaf. See `joinChannelExternally`.
   *
   * Reported to the caller because it is a useful diagnostic: it means this
   * device was already in the tree, so it forgot the room without leaving it.
   */
  resync: boolean
}

/**
 * Join a channel by the front door, with no invite and no one on the other side.
 *
 * Two checks before anything else, and neither is a formality:
 *
 * - the card must be a `GroupInfo`, and not some other frame that
 *   the server chose to deliver in its place;
 * - the group it describes must be THIS channel. Without this, a hostile server
 *   could answer the request for the public channel with the card of another channel, and
 *   the newcomer would join, in good faith, a place they never asked for, and end up
 *   inside in full view of everyone.
 *
 * The rest of the distrust lives in the library, and the library does it: `joinGroupExternal`
 * validates the tree against the `tree_hash` in the context, validates the credential of the
 * card's signer via the `authService` (which here is what binds the address to
 * the key, see `suite.ts`) and checks the card's own signature. A card
 * forged by a non-member passes none of the three.
 *
 * **Coming back on the same device means the old leaf is still there** (`resync`, RFC
 * 9420 §12.4.3.2). Forgetting the room on this device does not remove it from the tree, and the
 * library accepts a new leaf with a signature key that is already in
 * another leaf: it only compares leaves with each other when it validates a whole tree. A
 * tree with two identical leaves was then rejected for EVERYONE after that
 * ("signature keys not unique"): no card would open and no Add would pass. That is how
 * the public room got locked on 12/9/2026.
 *
 * We ask the tree that the library itself built, not our
 * own reading of the card: if it has another leaf with this device's key,
 * we retry with `resync`, which removes it in the same commit. It costs a second round
 * only for those who return. Another device on the same account has another key and keeps
 * its own leaf, as it always has.
 */
export async function joinChannelExternally(
  channel: string,
  groupInfoBytes: Uint8Array,
  keyPackage: KeyPackage,
  privatePackage: PrivateKeyPackage,
  authenticatedData?: Uint8Array,
): Promise<ExternalJoinResult> {
  const suite = await loadSuite()
  const decoded = decodeMlsMessage(groupInfoBytes, 0)
  if (!decoded) throw new Error("group info is malformed")

  const [message] = decoded
  if (message.wireformat !== "mls_group_info") throw new Error(`expected group info, got ${message.wireformat}`)

  const { groupId } = message.groupInfo.groupContext
  if (!namesChannel(groupId, channel)) throw new Error(`group info is for ${new TextDecoder().decode(groupId)}, not ${channel}`)

  const entrar = (resync: boolean) =>
    joinGroupExternal(message.groupInfo, keyPackage, privatePackage, resync, suite, undefined, enclaveClientConfig(), authenticatedData)

  let entrada = await entrar(false)
  const resync = outraFolhaComAChave(entrada.newState, keyPackage.leafNode.signaturePublicKey)
  if (resync) entrada = await entrar(true)

  return {
    session: { channel, state: entrada.newState, suite },
    commit: encodeMlsMessage({ version: "mls10", wireformat: "mls_public_message", publicMessage: entrada.publicMessage }),
    resync,
  }
}

/**
 * The authenticated data of a commit sent in the clear (an external commit), read from its bytes.
 *
 * An invite-link join (1.4.9) carries its signed invite token here. Every receiver reads it
 * BEFORE applying the commit, to decide; the bytes are covered by the joiner's leaf signature,
 * so a token changed on the way fails at `receive`. Returns `undefined` for anything else.
 */
export function authenticatedDataOfCommit(bytes: Uint8Array): Uint8Array | undefined {
  const decoded = decodeMlsMessage(bytes, 0)
  if (!decoded) return undefined
  const [message] = decoded
  if (message.wireformat !== "mls_public_message") return undefined
  const content = message.publicMessage.content
  if (content.contentType !== "commit" || content.sender.senderType !== "new_member_commit") return undefined
  return content.authenticatedData
}

/** Is there a leaf signed by this key other than ours? */
function outraFolhaComAChave(state: ClientState, chave: Uint8Array): boolean {
  const nossa = state.privatePath.leafIndex
  const arvore = state.ratchetTree
  for (let folha = 0; folha * 2 < arvore.length; folha++) {
    if (folha === nossa) continue
    const no = arvore[folha * 2]
    if (no?.nodeType !== "leaf") continue
    const outra = no.leaf.signaturePublicKey
    if (outra.length === chave.length && outra.every((byte, i) => byte === chave[i])) return true
  }
  return false
}

export interface SendResult {
  session: GroupSession
  ciphertext: Uint8Array
}

export async function encryptPayload(session: GroupSession, payload: Payload): Promise<SendResult> {
  const result = await createApplicationMessage(session.state, encodePayload(payload), session.suite)
  return {
    session: { ...session, state: result.newState },
    ciphertext: encodeMlsMessage({
      version: "mls10",
      wireformat: "mls_private_message",
      privateMessage: result.privateMessage,
    }),
  }
}

export type IncomingResult =
  | {
      kind: "payload"
      session: GroupSession
      payload: Payload
      sender: UserAddress
      /**
       * The leaf this came from, and the device key that signed it.
       *
       * `sender` is the PERSON and is what almost everything wants: who wrote it, who has
       * a role, who founded the channel. These two say which of their MACHINES it came from, and they exist
       * because of a payload that cannot be judged without them: the
       * `device.revoke`, where the question "who is revoking whom" is between
       * devices of the same account and the address is the same on both sides.
       *
       * MLS had already verified them, and this code used to drop them. See the
       * header of `openApplicationMessage`: the leaf travels signed inside the
       * `sender_data`, so this is protocol attribution and not a
       * declaration by the sender.
       */
      senderLeaf: number
      senderDeviceKey: Uint8Array
      /**
       * The account key from the credential of that leaf, read from the tree of the
       * message's epoch (the same as `sender`). `undefined` in a credential without it.
       */
      senderAccountKey: Uint8Array | undefined
    }
  | {
      kind: "epoch"
      session: GroupSession
      epoch: bigint
      /**
       * Present when this epoch came from an external commit (someone joined alone): who, and the
       * invite-link token when the join carried one that passed layer 1. See `ligacaoNaEntrada`.
       */
      entradaExterna?: EntradaExterna
    }
  | {
      kind: "ignored"
      session: GroupSession
      reason: string
      /**
       * The epoch that the frame itself declares, when the frame gets read.
       *
       * It is not decoration: it is what separates two refusals that look alike and are not
       * the same thing. A frame from an EARLIER epoch than ours will never open:
       * it is history sent before we joined, and forward secrecy
       * keeps it that way. A frame from a LATER epoch is the opposite:
       * the channel moved on without us, and that is real deafness.
       *
       * `undefined` when we could not even read the header (garbage, a wireformat we do not route):
       * then we do not know, and we do not pretend to.
       */
      epochDoFrame?: bigint | undefined
      /**
       * The frame opened, its payload failed the schema, and it is something a
       * person said (1.4.17). See `PayloadDesconhecido`. Absent otherwise.
       */
      desconhecido?: PayloadDesconhecido
      /**
       * A proposal sent on its own (1.4.20, G-1). It says nothing about whether this
       * device hears the channel, so it must not be counted as deafness: anybody could
       * otherwise make a healthy device ask for a new seat.
       */
      looseProposal?: true
      /** When this commit removed our leaf: the account whose commit it is, verified as any member commit. */
      removedBy?: UserAddress
    }

/**
 * What can be read, without the schema, from a payload this version does not
 * know (1.4.17): a type a newer client sent, or a known type with a field past
 * a bound.
 *
 * The frame decrypted, so the ratchet moved and the bytes cannot be opened
 * again: a client that drops it has lost it for good, and updating later does
 * not bring it back. With this the client keeps a marker in the conversation,
 * "a newer version sent this message", in the right room and at the right time.
 *
 * The rule a new payload type must follow to get a marker on older clients:
 * carry a string `id` and a numeric `sentAt`, as a message does. That is what
 * tells something a person said from a signal (typing, a call order, state),
 * which has neither and is dropped in silence, as before. This must be in a
 * released client BEFORE the first release that sends a new type.
 */
export interface PayloadDesconhecido {
  /** The payload's own `t`. */
  t: string
  id: string
  sentAt: number
  /** The room inside the channel, when the payload names one. */
  room?: string
  sender: UserAddress
  senderLeaf: number
  senderDeviceKey: Uint8Array
  senderAccountKey: Uint8Array | undefined
}

const TOKEN_DO_DESCONHECIDO = /^[A-Za-z0-9._:-]{1,64}$/

/** `t`, `id`, `sentAt` and `room` of an opened payload, read with no schema. `null` when it is not something a person said. */
function lerDesconhecido(bytes: Uint8Array): Pick<PayloadDesconhecido, "t" | "id" | "sentAt" | "room"> | null {
  let lido: unknown
  try {
    lido = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
  if (typeof lido !== "object" || lido === null || Array.isArray(lido)) return null
  const { t, id, sentAt, room } = lido as Record<string, unknown>
  if (typeof t !== "string" || !TOKEN_DO_DESCONHECIDO.test(t)) return null
  if (typeof id !== "string" || !TOKEN_DO_DESCONHECIDO.test(id)) return null
  if (typeof sentAt !== "number" || !Number.isFinite(sentAt) || sentAt < 0) return null
  return { t, id, sentAt, ...(typeof room === "string" && room.length <= 64 ? { room } : {}) }
}

/**
 * Whether a group id is this channel's, byte for byte like the server compares it. Never
 * through `TextDecoder`: it drops a leading byte order mark, so another id read the same.
 */
function namesChannel(groupId: Uint8Array, channel: string): boolean {
  const expected = new TextEncoder().encode(channel)
  return groupId.length === expected.length && expected.every((byte, i) => byte === groupId[i])
}

/**
 * The epoch a stored frame says `channel` reached: a commit opens its own plus one, an
 * application message was written in its own. `undefined` for anything else.
 *
 * Read from the clear header, exactly like the server reads it (`cabecalho-mls.ts`). The
 * server stores ONE commit per epoch, only for the epoch the channel is at, and no message
 * from ahead of it, but it can say that only of frames whose header names this group and is
 * of the kind it was sent as. Any other header proves nothing. See `welcomeGuard.ts` in the core.
 */
export function epochReached(bytes: Uint8Array, kind: "application" | "handshake", channel: string): bigint | undefined {
  let decoded
  try {
    decoded = decodeMlsMessage(bytes, 0)
  } catch {
    return undefined
  }
  const message = decoded?.[0]
  const header =
    message?.wireformat === "mls_private_message"
      ? message.privateMessage
      : message?.wireformat === "mls_public_message"
        ? message.publicMessage.content
        : undefined
  if (!header || !namesChannel(header.groupId, channel)) return undefined
  if (kind === "handshake") return header.contentType === "commit" ? header.epoch + 1n : undefined
  return message?.wireformat === "mls_private_message" && header.contentType === "application" ? header.epoch : undefined
}

/** The epoch declared in the frame header, without opening anything. */
function epochDeclarada(message: MLSMessage): bigint | undefined {
  if (message.wireformat === "mls_private_message") return message.privateMessage.epoch
  if (message.wireformat === "mls_public_message") return message.publicMessage.content.epoch
  if (message.wireformat === "mls_group_info") return message.groupInfo.groupContext.epoch
  return undefined
}

/**
 * The epoch that some MLS bytes declare in clear: private message, public message or card.
 *
 * It is what a server that cannot decrypt anything can read, and it is what the
 * one-commit-per-epoch rule uses. `undefined` for anything without a header.
 */
export function declaredEpoch(bytes: Uint8Array): bigint | undefined {
  let decoded
  try {
    decoded = decodeMlsMessage(bytes, 0)
  } catch {
    return undefined
  }
  return decoded ? epochDeclarada(decoded[0]) : undefined
}

/**
 * Decrypt and apply one inbound frame.
 *
 * A failure here is never fatal to the session — a hostile or buggy server can
 * inject garbage at will, and the correct response is to drop that frame and
 * keep the group state untouched, not to tear down the channel.
 */
export async function receive(session: GroupSession, ciphertext: Uint8Array): Promise<IncomingResult> {
  const decoded = decodeMlsMessage(ciphertext, 0)
  if (!decoded) return { kind: "ignored", session, reason: "malformed MLS frame" }

  const [message] = decoded
  if (message.wireformat !== "mls_private_message" && message.wireformat !== "mls_public_message") {
    return { kind: "ignored", session, reason: `unroutable wireformat ${message.wireformat}` }
  }
  const epochDoFrame = epochDeclarada(message)
  // Before anything opens it: the state, and the sender's ratchet, stay as they were. See `looseProposals.ts`.
  if (isLooseProposal(message)) {
    return { kind: "ignored", session, reason: "rejected: loose proposal", epochDoFrame, looseProposal: true }
  }

  // Application messages take the sender-preserving path; handshake traffic goes
  // through ts-mls's own state machine, which already reports the committer.
  if (message.wireformat === "mls_private_message") {
    let opened
    try {
      opened = await openApplicationMessage(session.state, message.privateMessage, session.suite)
    } catch (error) {
      return { kind: "ignored", session, reason: `rejected: ${(error as Error).message}`, epochDoFrame }
    }

    if (opened) {
      const next: GroupSession = { ...session, state: opened.newState }
      // In the tree of the message's epoch, not the current one: see `senderTree`.
      const sender = addressAtLeaf(opened.senderTree, opened.senderLeafIndex)
      const senderDeviceKey = deviceKeyAtLeaf(opened.senderTree, opened.senderLeafIndex)
      // Both read the SAME chain from the same leaf: either both come out or neither does.
      // The guard is still doubled, because a payload whose device we could not
      // name would become a `device.revoke` with no revoker.
      if (!sender || !senderDeviceKey) {
        return { kind: "ignored", session: next, reason: "sender leaf has no usable credential", epochDoFrame }
      }

      try {
        return {
          kind: "payload",
          session: next,
          payload: decodePayload(opened.applicationData),
          sender,
          senderLeaf: opened.senderLeafIndex,
          senderDeviceKey,
          senderAccountKey: accountKeyAtLeaf(opened.senderTree, opened.senderLeafIndex),
        }
      } catch (error) {
        const lido = lerDesconhecido(opened.applicationData)
        return {
          kind: "ignored",
          session: next,
          reason: `undecodable payload: ${(error as Error).message}`,
          epochDoFrame,
          ...(lido
            ? {
                desconhecido: {
                  ...lido,
                  sender,
                  senderLeaf: opened.senderLeafIndex,
                  senderDeviceKey,
                  senderAccountKey: accountKeyAtLeaf(opened.senderTree, opened.senderLeafIndex),
                },
              }
            : {}),
        }
      }
    }
  }

  let ligacao: ConviteAssinado | undefined
  const externo = message.wireformat === "mls_public_message" && message.publicMessage.content.sender.senderType === "new_member_commit"
  if (message.wireformat === "mls_public_message") {
    const recusa = remocaoIndevidaNumaEntrada(session.state, message.publicMessage)
    if (recusa) return { kind: "ignored", session, reason: `rejected: ${recusa}`, epochDoFrame }
    const lida = ligacaoNaEntrada(session, message.publicMessage)
    if (lida === "recusada") return { kind: "ignored", session, reason: "rejected: invite link join did not verify", epochDoFrame }
    ligacao = lida
  }

  let result
  try {
    result = await processMessage(message, session.state, makePskIndex(session.state, {}), acceptAll, session.suite)
  } catch (error) {
    const remocao = await tiraANossaFolha(session, message)
    if (remocao) {
      return {
        kind: "ignored",
        session: marcadaComoRemovida(session),
        reason: "removed from the group",
        epochDoFrame,
        ...(remocao.by ? { removedBy: remocao.by } : {}),
      }
    }
    return { kind: "ignored", session, reason: `rejected: ${(error as Error).message}`, epochDoFrame }
  }

  const next: GroupSession = { ...session, state: unblocked(result.newState) }
  if (result.kind === "newState") {
    const entradaExterna = externo && message.wireformat === "mls_public_message" ? quemEntrou(next, message.publicMessage, ligacao) : undefined
    return { kind: "epoch", session: next, epoch: result.newState.groupContext.epoch, ...(entradaExterna ? { entradaExterna } : {}) }
  }
  return { kind: "ignored", session: next, reason: "application message took the fallback path", epochDoFrame }
}

/**
 * Whether this commit, authenticated in our epoch, removes our leaf from the group.
 *
 * ts-mls should report it (`groupActiveState: removedFromGroup`), but it only gets
 * there after applying the commit's UpdatePath, and the path is encrypted for those who
 * STAY: the removed member cannot open it, and processing throws first ("Could not find
 * common ancestor"). Measured on 20/10/2026 (F7 of the sync audit). The
 * result was a zombie channel: still listed, deaf, asking to rejoin the very member who had just removed us.
 *
 * So we decide here, with the proofs that ts-mls requires of a member commit,
 * and no other trust: the encryption (or the membership tag, in a plaintext commit) with the keys
 * of this epoch, which the server does not have, and the leaf signature of the committer
 * (`unprotectPrivateMessage` and `unprotectPublicMessage` verify both). Only then
 * do we read the removal list, by value, looking for our leaf.
 */
async function tiraANossaFolha(session: GroupSession, mensagem: MLSMessage): Promise<{ by: UserAddress | undefined } | null> {
  const state = session.state
  let conteudo: FramedContent
  try {
    if (mensagem.wireformat === "mls_private_message") {
      if (mensagem.privateMessage.epoch !== state.groupContext.epoch) return null
      const aberto = await unprotectPrivateMessage(
        state.keySchedule.senderDataSecret,
        mensagem.privateMessage,
        state.secretTree,
        state.ratchetTree,
        state.groupContext,
        state.clientConfig.keyRetentionConfig,
        session.suite,
      )
      conteudo = aberto.content.content
    } else if (mensagem.wireformat === "mls_public_message") {
      if (mensagem.publicMessage.content.epoch !== state.groupContext.epoch) return null
      const aberto = await unprotectPublicMessage(
        state.keySchedule.membershipKey,
        state.groupContext,
        state.ratchetTree,
        mensagem.publicMessage,
        session.suite,
      )
      conteudo = aberto.content
    } else {
      return null
    }
  } catch {
    return null
  }
  if (conteudo.contentType !== "commit" || conteudo.sender.senderType !== "member") return null
  const nossa = state.privatePath.leafIndex
  const by = addressAtLeaf(state.ratchetTree, conteudo.sender.leafIndex)
  const removes = conteudo.commit.proposals.some(
    (proposta) => proposta.proposalOrRefType === "proposal" && proposta.proposal.proposalType === "remove" && proposta.proposal.remove.removed === nossa,
  )
  return removes ? { by } : null
}

/**
 * The same group, marked as ts-mls would mark it if it had managed to finish.
 *
 * Only the activity state changes. Whoever reads `groupActiveState` (the core, when
 * deciding to drop the channel) gets a single answer, whether it comes from ts-mls or
 * from here, and a group saved this way stays marked after reopening.
 */
function marcadaComoRemovida(session: GroupSession): GroupSession {
  return { ...session, state: { ...session.state, groupActiveState: { kind: "removedFromGroup" } } }
}

/**
 * An external commit may only remove the joiner's own old leaf (RFC 9420 §12.4.3.2).
 *
 * The library checks that there is at most one removal, and stops there: an external commit
 * that removed SOMEONE ELSE's leaf would pass and be applied by everyone.
 * Since an external commit is built from the public room's card, which any account can fetch,
 * that let anyone kick anyone they wanted, the founder included.
 *
 * The rule: the removed leaf must have the same signature key as the new leaf in the
 * commit's path, which is the joiner's leaf and the one that signs the commit. That is what
 * `joinChannelExternally` does in the `resync`. And nothing by reference: the RFC does not
 * let an external commit reference proposals that the joiner could never have validated.
 *
 * Checked on the plaintext content before the library processes the message. Nothing is
 * accepted here, only refused, so reading before the signature is verified opens no door.
 *
 * @returns the reason for refusal, or `undefined` if the commit can proceed.
 */
function remocaoIndevidaNumaEntrada(state: ClientState, mensagem: PublicMessage): string | undefined {
  const conteudo = mensagem.content
  if (conteudo.sender.senderType !== "new_member_commit" || conteudo.contentType !== "commit") return undefined
  const { proposals, path } = conteudo.commit
  if (proposals.some((proposta) => proposta.proposalOrRefType === "reference")) {
    return "external commit references proposals"
  }
  const remocoes = proposals.flatMap((proposta) =>
    proposta.proposalOrRefType === "proposal" && proposta.proposal.proposalType === "remove" ? [proposta.proposal.remove.removed] : [],
  )
  if (remocoes.length === 0) return undefined
  if (!path) return "external commit removes a leaf without a path"
  const nova = path.leafNode.signaturePublicKey
  for (const folha of remocoes) {
    const no = state.ratchetTree[folha * 2]
    const antiga = no?.nodeType === "leaf" ? no.leaf.signaturePublicKey : undefined
    if (!antiga || antiga.length !== nova.length || antiga.some((byte, i) => byte !== nova[i])) {
      return `external commit removes leaf ${folha}, which is not the joiner's own`
    }
  }
  return undefined
}

/** Who came in by an external commit, and with which invite-link token if any: for the receiver's own judgement (layer 2). */
export interface EntradaExterna {
  address: UserAddress
  leaf: number
  convite?: ConviteAssinado
}

/**
 * Layer 1 of an invite-link join (1.4.9): a check every device makes the same way, and the
 * server makes too before it accepts the commit (`ligacoes.ts`), so that a commit the server
 * accepts is never one the members refuse (that would jam the channel's epoch).
 *
 * Only for an external commit that carries authenticated data (the common room's carries
 * none, and keeps its path). The data must be a link join; its token must verify (shape,
 * device chain, signature) and be for this group; and the link key's proof must cover this
 * epoch and the joiner's leaf. Nothing here reads state that members could hold differently.
 * Whether the token's device is a member, whether its maker may invite, and whether the link
 * was revoked or expired: layer 2, in the core, which removes; it never refuses a commit.
 *
 * @returns `undefined` when this is not a link join, the token when it passes, `"recusada"` when not.
 */
function ligacaoNaEntrada(session: GroupSession, mensagem: PublicMessage): ConviteAssinado | "recusada" | undefined {
  const conteudo = mensagem.content
  if (conteudo.sender.senderType !== "new_member_commit" || conteudo.contentType !== "commit") return undefined
  if (conteudo.authenticatedData.length === 0) return undefined
  const entrada = lerEntrada(conteudo.authenticatedData)
  if (!entrada) return "recusada"
  const convite = verificarConviteSincrono(entrada.convite, { canal: session.channel })
  if (!convite) return "recusada"
  const path = conteudo.commit.path
  if (!path) return "recusada"
  const lugar = { canal: session.channel, epoch: conteudo.epoch, folha: path.leafNode.signaturePublicKey }
  if (!verificarProva(fromBase64(convite.linkPub), lugar, fromBase64(entrada.prova))) return "recusada"
  return convite
}

function quemEntrou(session: GroupSession, mensagem: PublicMessage, convite: ConviteAssinado | undefined): EntradaExterna | undefined {
  const conteudo = mensagem.content
  const chave = conteudo.contentType === "commit" ? conteudo.commit.path?.leafNode.signaturePublicKey : undefined
  if (!chave) return undefined
  const arvore = session.state.ratchetTree
  for (let folha = 0; folha * 2 < arvore.length; folha++) {
    const no = arvore[folha * 2]
    if (no?.nodeType !== "leaf" || !iguais(no.leaf.signaturePublicKey, chave)) continue
    const address = addressAtLeaf(arvore, folha)
    return address ? { address, leaf: folha, ...(convite ? { convite } : {}) } : undefined
  }
  return undefined
}

function iguais(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

/**
 * The signature public key sitting in a member's leaf of the ratchet tree.
 *
 * The key of the DEVICE that person is speaking from: it signs everything sent
 * from it. Use it to verify a particular device, not for safety numbers;
 * that is why `memberAccountKey` exists alongside it.
 */
export function memberSigningKey(session: GroupSession, address: UserAddress): Uint8Array | null {
  return memberSigningKeys(session, address)[0] ?? null
}

/**
 * Device keys for ALL leaves of a person, in leaf order.
 *
 * An account with three devices has three distinct leaf keys, and the question
 * "did this person sign this?" only has an honest answer against the set: with
 * the singular function above, a payload signed by someone's second device would
 * appear not to be theirs.
 *
 * Empty list for anyone not in the tree, the same answer as the `null` from
 * the singular function, without forcing the caller to tell absence from a single leaf.
 */
export function memberSigningKeys(session: GroupSession, address: UserAddress): Uint8Array[] {
  const tree = session.state.ratchetTree
  const keys: Uint8Array[] = []
  for (const leafIndex of leavesOf(tree, address)) {
    const node = tree[leafIndex * 2]
    if (node?.nodeType !== "leaf") continue
    keys.push(node.leaf.signaturePublicKey)
  }
  return keys
}

/**
 * The leaves a person occupies in this group.
 *
 * The shortcut a kick needs: `removeMembers` takes leaf indices, and
 * removing a person means removing all their leaves in one commit. Calling this and passing
 * the whole result is the difference between kicking someone and disconnecting
 * one of their computers.
 */
export function memberLeaves(session: GroupSession, address: UserAddress): number[] {
  return leavesOf(session.state.ratchetTree, address)
}

/**
 * The ACCOUNT key of a member, read from the chain in the leaf.
 *
 * **This is what safety numbers compare**, and the reason is symmetry: the number is
 * calculated over both keys and read aloud by both sides. If one side used the account
 * key and the other the device key, the two numbers would diverge even with no one in
 * the middle, and a safety number that disagrees by construction is worse than none,
 * because it teaches you to ignore it. Over account keys the number is the same from
 * any device and says what it always said: this is the person.
 *
 * Safe to read without revalidation: `addressBindingAuthService` refused any leaf whose
 * chain did not close, so this account key is the one whose digest is the address.
 */
export function memberAccountKey(session: GroupSession, address: UserAddress): Uint8Array | null {
  const tree = session.state.ratchetTree
  const leafIndex = leafIndexOf(tree, address)
  if (leafIndex === undefined) return null
  return accountKeyAtLeaf(tree, leafIndex) ?? null
}

/**
 * Which epoch a group is on.
 *
 * The one number that says whether a commit has landed since a moment ago —
 * which is how concurrent repairs stay out of each other's way: whoever is
 * about to issue a second remove-and-add checks this first, sees somebody
 * else's commit already applied, and does nothing instead of forking the very
 * channel the repair exists to heal.
 */
export function epochOf(session: GroupSession): bigint {
  return session.state.groupContext.epoch
}

// --------------------------------------------------------------- persistence

/**
 * Serialise a live group so it survives a restart.
 *
 * This blob is the most sensitive thing the client ever writes: it contains the
 * current epoch secrets, and anyone holding it can read the channel until the
 * next commit. It must only ever be stored inside the encrypted vault — never
 * logged, never synced, never sent to a server.
 */
export function exportSession(session: GroupSession): Uint8Array {
  return encodeGroupState(session.state)
}

export async function importSession(channel: string, blob: Uint8Array): Promise<GroupSession> {
  const suite = await loadSuite()
  const decoded = decodeGroupState(blob, 0)
  if (!decoded) throw new Error(`stored state for ${channel} is corrupt`)

  const [groupState] = decoded
  // The config is behaviour, not state, so it is reapplied from code rather than
  // restored. That way a change to padding or key retention takes effect on the
  // next launch instead of being frozen into old vaults.
  return { channel, state: { ...unblocked(groupState), clientConfig: enclaveClientConfig() }, suite }
}

/**
 * A key package plus its private half, in a form the vault can hold.
 *
 * Both halves must persist: a Welcome can arrive days after we published the
 * package, and without the private half we simply cannot join.
 */
export interface StoredKeyPackage {
  wire: Uint8Array
  initPrivateKey: Uint8Array
  hpkePrivateKey: Uint8Array
  signaturePrivateKey: Uint8Array
}

export function exportKeyPackage(generated: GeneratedKeyPackage): StoredKeyPackage {
  return {
    wire: generated.wire,
    initPrivateKey: generated.privatePackage.initPrivateKey,
    hpkePrivateKey: generated.privatePackage.hpkePrivateKey,
    signaturePrivateKey: generated.privatePackage.signaturePrivateKey,
  }
}

export function importKeyPackage(stored: StoredKeyPackage): {
  publicPackage: KeyPackage
  privatePackage: PrivateKeyPackage
} {
  return {
    publicPackage: decodeKeyPackage(stored.wire),
    privatePackage: {
      initPrivateKey: stored.initPrivateKey,
      hpkePrivateKey: stored.hpkePrivateKey,
      signaturePrivateKey: stored.signaturePrivateKey,
    },
  }
}

export function decodeKeyPackage(bytes: Uint8Array): KeyPackage {
  const decoded = decodeMlsMessage(bytes, 0)
  if (!decoded) throw new Error("key package is malformed")
  const [message]: [MLSMessage, number] = decoded
  if (message.wireformat !== "mls_key_package") throw new Error(`expected a key package, got ${message.wireformat}`)
  return message.keyPackage
}

/**
 * The device chain that a key package carries, verified, or `undefined`.
 *
 * **This runs BEFORE the package is spent, and that is its reason for existing.**
 * The same verification lives in `addressBindingAuthService` (`suite.ts`) and
 * ts-mls runs it inside `createCommit`: a leaf with a broken chain makes the
 * commit fail. But by then the package has already been claimed from the server, and
 * a claimed package never goes back to the pool. The inviter needs to decide
 * package by package, before the commit, what goes in and what gets discarded, and
 * for that it must read the chain here.
 *
 * All THREE links, not two. The first two are `verifyDeviceChain`: the address is
 * the hash of the account key, and the account signed the device key. The third is
 * what `suite.ts` does and must be repeated here: the device key of the credential
 * is the one that signs THIS leaf (`leafNode.signaturePublicKey`). Without it, a
 * credential copied from another device and pasted into a leaf signed by any key
 * would pass the first two and waste the commit, only to fail inside it.
 *
 * Never throws: an unreadable credential, of another type, or with a broken link
 * returns `undefined`, the same silent refusal as `verifyDeviceChain`.
 */
export function credentialOfKeyPackage(keyPackage: KeyPackage): DeviceCredential | undefined {
  try {
    const credential = keyPackage.leafNode.credential
    if (credential.credentialType !== "basic") return undefined
    const chain = decodeDeviceCredential(credential.identity)
    if (!chain) return undefined
    if (!verifyDeviceChain(chain)) return undefined
    if (!bytesEqual(chain.deviceKey, keyPackage.leafNode.signaturePublicKey)) return undefined
    return chain
  } catch {
    return undefined
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}
