import { type Payload as PayloadT } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { entradasDoCanal, shasDoPayload } from "@enclave/client-core"
import {
  ate,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"

/**
 * Issue #7: a member who joins AFTER an image was posted reads the message
 * (the channel's past, from the members, D2) but "Fetch" said that no device of
 * the account and no connected member has the image, with the poster online.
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

function imagem(corpo: string, bytes: Uint8Array): PayloadT {
  const inline = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
  return {
    t: "message",
    id: crypto.randomUUID(),
    sentAt: Date.now(),
    body: corpo,
    attachments: [{ url: "", key: "", nonce: "", digest: "", kind: "image", name: "foto.png", mediaType: "image/png", byteLength: bytes.length, inline }],
    links: [],
    mentions: [],
  } as unknown as PayloadT
}

describe("an image posted before a member joined (issue #7)", { timeout: 120_000 }, () => {
  it("the late member fetches it from the poster, who is online", async () => {
    const [ana, bruno] = await contasDeTeste(servidor, ["Ana", "Bruno"], { salaComum: false })
    abertas.push(ana!, bruno!)
    const canal = await canalComTodos(servidor, ana!, [])
    const bytes = Uint8Array.from(randomBytes(20_000))
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
    await ana!.session.send(canal, imagem("antes de entrares", bytes))
    await ana!.session.flush()

    // Bruno joins after the image.
    await ana!.session.seat(canal, bruno!.address)
    await ate(() => bruno!.session.channels.includes(canal), "Bruno joins the channel")
    const entrada = (): ReturnType<typeof entradasDoCanal>[number] | undefined =>
      entradasDoCanal(bruno!.vault.contents, canal).find((e) => e.payload["body"] === "antes de entrares")
    await ate(() => entrada() !== undefined, "Bruno reads the message from before he joined", 60_000)
    // The past comes without the image's bytes (D2 leaves them out): the attachment is a placeholder.
    expect(shasDoPayload(entrada()!.payload)).toEqual([])

    const desfecho = await bruno!.session.trazerMedia({ channel: canal, alvo: entrada()!.payload["id"] as string, indice: 0 })
    expect(desfecho).toEqual({ ok: true })
    const sha = shasDoPayload(entrada()!.payload)[0]
    expect(sha).toBeDefined()
    const tem = await bruno!.session.bytesDeMedia(sha!)
    expect(tem && Buffer.from(tem).equals(Buffer.from(bytes))).toBe(true)
  })
})
