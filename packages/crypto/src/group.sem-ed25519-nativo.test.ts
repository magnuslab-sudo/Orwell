import { generateIdentity, parseServerName, type Payload } from "@enclave/protocol"
import { ed25519 } from "@noble/curves/ed25519.js"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { addMembers, createChannel, decodeKeyPackage, encryptPayload, generateKeyPackages, joinChannel, receive } from "./group.js"
import { loadSuite } from "./suite.js"

/**
 * A browser without WebCrypto Ed25519 (Chrome and Edge before 137, Safari before 17,
 * Firefox before 129). ts-mls 1.6.2 sent every Ed25519 call to `crypto.subtle`
 * whenever `subtle` existed, with no probe: such a browser could not mint a key
 * package, sign a commit or verify any MLS message. Nobody could seat it.
 *
 * `patches/ts-mls+1.6.2.patch` probes WebCrypto Ed25519 once and falls back to
 * noble. Ed25519 is deterministic, so the bytes are the same either way.
 *
 * This file stubs `crypto.subtle` before the suite loads. Vitest runs each file in
 * its own worker, so the stub does not leak into the other tests.
 */

const HOME = parseServerName("enclave.test")
let recusas = 0

function nomeDe(algoritmo: unknown): string {
  if (typeof algoritmo === "string") return algoritmo
  if (algoritmo && typeof algoritmo === "object" && "name" in algoritmo) return String(algoritmo.name)
  return ""
}

function semCurvas<T extends (...args: never[]) => unknown>(original: T, posicao: number): T {
  return ((...args: unknown[]) => {
    const nome = nomeDe(args[posicao]).toUpperCase()
    if (nome === "ED25519" || nome === "X25519") {
      recusas++
      return Promise.reject(new DOMException("Algorithm: Unrecognized name", "NotSupportedError"))
    }
    return (original as unknown as (...a: unknown[]) => unknown)(...args)
  }) as unknown as T
}

beforeAll(() => {
  const subtle = globalThis.crypto.subtle
  // Capture the originals BEFORE spying: after `spyOn`, `subtle.importKey` is the spy.
  const importKey = subtle.importKey.bind(subtle)
  const generateKey = subtle.generateKey.bind(subtle)
  const sign = subtle.sign.bind(subtle)
  const verify = subtle.verify.bind(subtle)
  vi.spyOn(subtle, "importKey").mockImplementation(semCurvas(importKey, 2))
  vi.spyOn(subtle, "generateKey").mockImplementation(semCurvas(generateKey, 0))
  vi.spyOn(subtle, "sign").mockImplementation(semCurvas(sign, 0))
  vi.spyOn(subtle, "verify").mockImplementation(semCurvas(verify, 0))
})

afterAll(() => {
  vi.restoreAllMocks()
})

function text(body: string): Payload {
  return { t: "message", id: crypto.randomUUID(), sentAt: 1_700_000_000_000, body, attachments: [], mentions: [], links: [] }
}

describe("MLS without WebCrypto Ed25519", () => {
  it("signs with the same bytes as noble and verifies", async () => {
    const suite = await loadSuite()
    const chave = ed25519.utils.randomSecretKey()
    const publica = ed25519.getPublicKey(chave)
    const mensagem = new TextEncoder().encode("orwell")
    const assinatura = await suite.signature.sign(chave, mensagem)
    expect(Buffer.from(assinatura).toString("hex")).toBe(Buffer.from(ed25519.sign(mensagem, chave)).toString("hex"))
    await expect(suite.signature.verify(publica, mensagem, assinatura)).resolves.toBe(true)
    const outra = Uint8Array.from(assinatura)
    outra[0] = (outra[0] ?? 0) ^ 1
    await expect(suite.signature.verify(publica, mensagem, outra)).resolves.toBe(false)
    // The stub really refused: the probe hit it.
    expect(recusas).toBeGreaterThan(0)
  })

  it("signs with a PKCS#8 key minted by a browser that had WebCrypto Ed25519", async () => {
    const suite = await loadSuite()
    const chave = ed25519.utils.randomSecretKey()
    const pkcs8 = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20, ...chave])
    const mensagem = new TextEncoder().encode("vault")
    const assinatura = await suite.signature.sign(pkcs8, mensagem)
    expect(ed25519.verify(assinatura, mensagem, ed25519.getPublicKey(chave))).toBe(true)
  })

  it("mints key packages, seats a member and carries a message", async () => {
    const alice = generateIdentity(HOME)
    const bob = generateIdentity(HOME)
    const pacotes = await generateKeyPackages(bob, 3)
    expect(pacotes).toHaveLength(3)
    const [pacote] = pacotes
    if (!pacote) throw new Error("no key package")

    const canal = await createChannel(alice, "!velho:enclave.test")
    const convite = await addMembers(canal, [decodeKeyPackage(pacote.wire)])
    const sessaoBob = await joinChannel("!velho:enclave.test", convite.welcome, pacote.publicPackage, pacote.privatePackage)

    const enviado = await encryptPayload(convite.session, text("sem curvas nativas"))
    const recebido = await receive(sessaoBob, enviado.ciphertext)
    expect(recebido.kind).toBe("payload")
    if (recebido.kind !== "payload") return
    expect(recebido.payload).toMatchObject({ t: "message", body: "sem curvas nativas" })
    expect(recebido.sender).toBe(alice.address)
  })
})
