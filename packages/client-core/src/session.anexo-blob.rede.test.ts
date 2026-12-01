import { type Payload } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it } from "vitest"
import {
  ate,
  ateQue,
  canalComTodos,
  contasDeTeste,
  desligarContas,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { entradasDoCanal, shasDoPayload, type VaultContents } from "@enclave/client-core"

/**
 * P-13 (1.3.43): an attachment asked for by one member comes through the blob
 * store, and no relay is stored for the whole channel. Before, the answer was a
 * stored message every member received and the server kept for 30 days. With
 * the store off on the server, the stored relay is still the answer.
 */

const abertas: ContaDeTeste[] = []
let servidor: ServidorDeTeste | undefined

afterEach(async () => {
  desligarContas(abertas.splice(0))
  await servidor?.fechar()
  servidor = undefined
})

function png(tamanho: number): string {
  const bytes = Uint8Array.from(randomBytes(tamanho))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
}

function mensagem(corpo: string, inline?: string): Payload {
  return {
    t: "message",
    id: crypto.randomUUID(),
    sentAt: Date.now(),
    body: corpo,
    attachments: inline ? [{ url: "", key: "", nonce: "", digest: "", kind: "image", name: "foto.png", mediaType: "image/png", byteLength: inline.length, inline }] : [],
    links: [],
    mentions: [],
  } as unknown as Payload
}

const entradaDe = (contents: VaultContents, canal: string, corpo: string) => entradasDoCanal(contents, canal).find((e) => e.payload["body"] === corpo)

function eventosNoServidor(s: ServidorDeTeste, canal: string): number {
  const base = new DatabaseSync(s.baseDeDados, { readOnly: true })
  try {
    return (base.prepare("SELECT COUNT(*) AS n FROM events WHERE channel = ?").get(canal) as { n: number }).n
  } finally {
    base.close()
  }
}

/** Ana sends a photo; Bruno's store fails to keep it, so Bruno must ask a member for it. */
async function brunoSemAFoto(s: ServidorDeTeste): Promise<{ ana: ContaDeTeste; bruno: ContaDeTeste; canal: string; id: string; sha: string }> {
  const [ana, bruno] = await contasDeTeste(s, ["Ana", "Bruno"])
  abertas.push(ana!, bruno!)
  const canal = await canalComTodos(s, ana!, [bruno!])
  bruno!.armazem.falharProxima()
  await ana!.session.send(canal, mensagem("o lagar", png(30_000)))
  await ate(() => entradaDe(bruno!.vault.contents, canal, "o lagar") !== undefined, "a referência chega ao Bruno")
  const entrada = entradaDe(bruno!.vault.contents, canal, "o lagar")!
  const sha = shasDoPayload(entrada.payload)[0]!
  await ateQue(async () => (await bruno!.session.bytesDeMedia(sha)) === null, "a escrita falhou no Bruno")
  await ana!.session.flush()
  return { ana: ana!, bruno: bruno!, canal, id: entrada.payload["id"] as string, sha }
}

describe("a requested attachment through the blob store (P-13)", () => {
  it("comes over HTTP with its address in a signal; the server stores no relay for the channel", async () => {
    servidor = await levantarServidor()
    const { ana, bruno, canal, id, sha } = await brunoSemAFoto(servidor)
    const antes = eventosNoServidor(servidor, canal)
    expect(await bruno.session.trazerMedia({ channel: canal, alvo: id, indice: 0 })).toEqual({ ok: true })
    await ateQue(async () => (await bruno.session.bytesDeMedia(sha)) !== null, "a foto chega ao Bruno")
    expect(Buffer.from((await bruno.session.bytesDeMedia(sha))!).equals(Buffer.from((await ana.session.bytesDeMedia(sha))!))).toBe(true)
    expect(bruno.session.estatisticasDaSincronia.anexosPorBlob).toBe(1)
    expect(eventosNoServidor(servidor, canal)).toBe(antes)
  }, 90_000)

  it("with the store off, the stored relay still answers", async () => {
    servidor = await levantarServidor({ blobs: { ligado: false, tectos: {} } })
    const { ana, bruno, canal, id, sha } = await brunoSemAFoto(servidor)
    const antes = eventosNoServidor(servidor, canal)
    expect(await bruno.session.trazerMedia({ channel: canal, alvo: id, indice: 0 })).toEqual({ ok: true })
    await ateQue(async () => (await bruno.session.bytesDeMedia(sha)) !== null, "a foto chega ao Bruno")
    expect(bruno.session.estatisticasDaSincronia.anexosPorBlob).toBe(0)
    expect(eventosNoServidor(servidor, canal)).toBeGreaterThan(antes)
    void ana
  }, 90_000)
})
