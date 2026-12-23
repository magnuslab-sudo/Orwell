import { generateIdentity, parseServerName, toBase64 } from "@enclave/protocol"
import { createApplicationMessage, encodeMlsMessage } from "ts-mls"
import { describe, expect, it } from "vitest"
import { addMembers, createChannel, decodeKeyPackage, generateKeyPackages, joinChannel, receive, type GroupSession } from "./group.js"

/**
 * A frame that opens and whose payload this version has no schema for (1.4.17).
 *
 * Before, `receive` said "ignored" and nothing else: a message of a type a newer
 * client sent was dropped with no trace, and updating did not bring it back,
 * because the ratchet had already moved. Now `receive` reads `t`, `id`,
 * `sentAt` and `room` from it without the schema, so the client can keep a
 * marker in the conversation. Only a payload with an `id` and a `sentAt` is
 * something a person said: a signal of a new type has neither, and leaves no
 * marker.
 */

const HOME = parseServerName("enclave.test")
const CANAL = "!geral:enclave.test"

async function par(): Promise<{ ana: GroupSession; bruno: GroupSession; enderecoDaAna: string }> {
  const ana = generateIdentity(HOME)
  const bruno = generateIdentity(HOME)
  const [pacote] = await generateKeyPackages(bruno, 1)
  const criado = await createChannel(ana, CANAL)
  const convite = await addMembers(criado, [decodeKeyPackage(pacote!.wire)])
  const doBruno = await joinChannel(CANAL, convite.welcome, pacote!.publicPackage, pacote!.privatePackage)
  return { ana: convite.session, bruno: doBruno, enderecoDaAna: ana.address }
}

/** Encrypted by hand: `encryptPayload` refuses what the schema refuses. */
async function cifrar(grupo: GroupSession, payload: unknown): Promise<Uint8Array> {
  const bytes = typeof payload === "string" ? new TextEncoder().encode(payload) : new TextEncoder().encode(JSON.stringify(payload))
  const resultado = await createApplicationMessage(grupo.state, bytes, grupo.suite)
  return encodeMlsMessage({ version: "mls10", wireformat: "mls_private_message", privateMessage: resultado.privateMessage })
}

describe("receive: a payload of a type this version does not know", () => {
  it("something a person said (an id and a sentAt) comes back with its type, id, time, room and sender", async () => {
    const { ana, bruno, enderecoDaAna } = await par()
    const recebido = await receive(bruno, await cifrar(ana, { t: "future.kind", id: "abc-123", sentAt: 1_700_000_000_000, room: "prensa", novo: { x: 1 } }))
    expect(recebido.kind).toBe("ignored")
    if (recebido.kind !== "ignored") return
    expect(recebido.reason.startsWith("undecodable payload")).toBe(true)
    expect(recebido.desconhecido).toMatchObject({ t: "future.kind", id: "abc-123", sentAt: 1_700_000_000_000, room: "prensa", sender: enderecoDaAna })
    expect(toBase64(recebido.desconhecido!.senderDeviceKey).length).toBeGreaterThan(10)
  })

  it("a known type with a field past its bound is the same case", async () => {
    const { ana, bruno } = await par()
    const recebido = await receive(bruno, await cifrar(ana, { t: "message", id: "m-1", sentAt: 5, body: 42, attachments: [] }))
    expect(recebido.kind === "ignored" && recebido.desconhecido).toMatchObject({ t: "message", id: "m-1", sentAt: 5 })
    expect(recebido.kind === "ignored" && recebido.desconhecido && "room" in recebido.desconhecido).toBe(false)
  })

  it("a signal of a new type (no id, or no sentAt) has no marker", async () => {
    for (const payload of [{ t: "future.signal", at: 1 }, { t: "future.kind", id: "so-id" }, { t: "future.kind", sentAt: 3 }]) {
      const { ana, bruno } = await par()
      const recebido = await receive(bruno, await cifrar(ana, payload))
      expect(recebido.kind).toBe("ignored")
      expect(recebido.kind === "ignored" && recebido.desconhecido).toBeUndefined()
    }
  })

  it("what is not an object, an id that is not a plain token, or values of the wrong kind leave no marker", async () => {
    for (const payload of [
      "isto não é JSON",
      JSON.stringify([1, 2, 3]),
      JSON.stringify({ t: 7, id: "a", sentAt: 1 }),
      JSON.stringify({ t: "future.kind", id: "a b\nc", sentAt: 1 }),
      JSON.stringify({ t: "future.kind", id: "x".repeat(65), sentAt: 1 }),
      JSON.stringify({ t: "future.kind", id: "a", sentAt: "ontem" }),
      JSON.stringify({ t: "x".repeat(65), id: "a", sentAt: 1 }),
    ]) {
      const { ana, bruno } = await par()
      const recebido = await receive(bruno, await cifrar(ana, payload))
      expect(recebido.kind).toBe("ignored")
      expect(recebido.kind === "ignored" && recebido.desconhecido).toBeUndefined()
    }
  })

  it("a room that is not a short string is left out, and the marker stays", async () => {
    const { ana, bruno } = await par()
    const recebido = await receive(bruno, await cifrar(ana, { t: "future.kind", id: "a", sentAt: 1, room: { x: 1 } }))
    expect(recebido.kind === "ignored" && recebido.desconhecido).toMatchObject({ t: "future.kind", id: "a", sentAt: 1 })
    expect(recebido.kind === "ignored" && recebido.desconhecido && "room" in recebido.desconhecido).toBe(false)
  })
})
