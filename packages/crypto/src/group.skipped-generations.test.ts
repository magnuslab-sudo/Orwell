import { generateIdentity, parseServerName, type Payload } from "@enclave/protocol"
import { deriveTreeSecret } from "ts-mls/crypto/kdf.js"
import { deriveKey, deriveNonce } from "ts-mls/secretTree.js"
import { describe, expect, it } from "vitest"
import { exportarCompacto, importarCompacto } from "./estadoCompacto.js"
import { addMembers, createChannel, encryptPayload, exportSession, generateKeyPackages, importSession, joinChannel, receive, type GroupSession } from "./group.js"

/**
 * N-8: a skipped generation kept the sender's chain secret, so a vault opened later gave every
 * following key of that sender in the epoch, also of messages deleted since. Now it keeps
 * the key and the nonce of that one message (the patch to ts-mls, `patches/README.md`).
 */
const SERVER = parseServerName("localhost:8448")
const CHANNEL = "!lagar:localhost:8448"
const text = (body: string): Payload => ({ t: "message", id: `id-${body}-000001`, body, sentAt: 1, mentions: [], attachments: [] })

async function pair(): Promise<{ ana: GroupSession; rui: GroupSession }> {
  const [pack] = await generateKeyPackages(generateIdentity(SERVER), 1)
  const invite = await addMembers(await createChannel(generateIdentity(SERVER), CHANNEL), [pack!.publicPackage])
  return { ana: invite.session, rui: await joinChannel(CHANNEL, invite.welcome, pack!.publicPackage, pack!.privatePackage) }
}

/** Ana says `n` messages; the ciphertexts, in order. */
async function say(ana: GroupSession, n: number): Promise<{ ana: GroupSession; said: Uint8Array[] }> {
  const said: Uint8Array[] = []
  for (let i = 0; i < n; i++) {
    const sent = await encryptPayload(ana, text(`m${i}`))
    ana = sent.session
    said.push(sent.ciphertext)
  }
  return { ana, said }
}

async function open(rui: GroupSession, frame: Uint8Array): Promise<{ rui: GroupSession; body: string | null }> {
  const read = await receive(rui, frame)
  return { rui: read.session, body: read.kind === "payload" && read.payload.t === "message" ? read.payload.body : null }
}

/** Ana's application ratchet (leaf 0, node 0) as Rui holds it. */
const ratchetOfAna = (rui: GroupSession) => rui.state.secretTree[0]!.application

/** The same state as a version before the patch left it: chain secrets in the place of the skipped keys. */
async function asBefore(start: GroupSession, now: GroupSession): Promise<GroupSession> {
  let { secret, generation } = ratchetOfAna(start)
  const { kdf } = now.suite
  const unusedGenerations = { ...ratchetOfAna(now).unusedGenerations }
  for (; generation < ratchetOfAna(now).generation; generation++) {
    if (unusedGenerations[generation]) unusedGenerations[generation] = secret
    secret = await deriveTreeSecret(secret, "secret", generation, kdf.size, kdf)
  }
  const secretTree = now.state.secretTree.slice()
  secretTree[0] = { ...secretTree[0]!, application: { ...ratchetOfAna(now), unusedGenerations } }
  return { ...now, state: { ...now.state, secretTree } }
}

describe("a skipped message", () => {
  it("leaves nothing in the state that gives the key of another message", async () => {
    const { ana, rui } = await pair()
    const before = ratchetOfAna(rui)
    const { said } = await say(ana, 4)
    const { rui: after, body } = await open(rui, said[3]!)
    expect(body).toBe("m3")

    const { suite } = after
    const skipped = ratchetOfAna(after).unusedGenerations
    expect(Object.keys(skipped)).toEqual(["0", "1", "2"])
    let secret = before.secret
    for (let generation = 0; generation < 4; generation++) {
      const [key, nonce] = [await deriveKey(secret, generation, suite), await deriveNonce(secret, generation, suite)]
      if (generation < 3) expect(skipped[generation]).toEqual(new Uint8Array([...key, ...nonce]))
      for (const kept of Object.values(skipped)) expect(kept).not.toEqual(secret)
      secret = await deriveTreeSecret(secret, "secret", generation, suite.kdf.size, suite.kdf)
    }
  })

  it("still opens, once, in any order inside the window of 64, also after the vault was saved and read", async () => {
    const { ana, rui: start } = await pair()
    const { said } = await say(ana, 65)
    let rui = (await open(start, said[64]!)).rui
    const saved = [
      async (s: GroupSession) => s,
      async (s: GroupSession) => importSession(CHANNEL, exportSession(s)),
      async (s: GroupSession) => importarCompacto(CHANNEL, exportarCompacto(s)),
    ]
    for (const [turn, i] of [63, 0, 31, 7, 50].entries()) {
      rui = await saved[turn % 3]!(rui)
      const read = await open(rui, said[i]!)
      expect(read.body).toBe(`m${i}`)
      rui = read.rui
      const again = await receive(rui, said[i]!)
      expect(again.kind).toBe("ignored")
    }
  })

  it("past the window is gone, as before, and the window holds the newest 64", async () => {
    const { ana, rui } = await pair()
    const { said } = await say(ana, 71)
    const { rui: after } = await open(rui, said[70]!)
    const kept = Object.keys(ratchetOfAna(after).unusedGenerations).map(Number)
    expect(kept).toHaveLength(64)
    expect(Math.min(...kept)).toBe(6)
    expect((await open(after, said[5]!)).body).toBeNull()
    expect((await open(after, said[6]!)).body).toBe("m6")
  })

  it("kept by an older version still opens, and its secrets go at the sender's next message", async () => {
    const { ana, rui: start } = await pair()
    const { said } = await say(ana, 6)
    const old = await asBefore(start, (await open(start, said[3]!)).rui)
    expect(ratchetOfAna(old).unusedGenerations[1]).toHaveLength(old.suite.kdf.size)
    const vault = await importSession(CHANNEL, exportSession(old))

    const next = await open(vault, said[4]!)
    expect(next.body).toBe("m4")
    for (const kept of Object.values(ratchetOfAna(next.rui).unusedGenerations)) expect(kept).toHaveLength(44)
    expect((await open(next.rui, said[1]!)).body).toBe("m1")
    expect((await open(vault, said[2]!)).body).toBe("m2")
  })

})
