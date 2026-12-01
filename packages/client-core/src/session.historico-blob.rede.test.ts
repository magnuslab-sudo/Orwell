import { friendsOfTies, type Payload } from "@enclave/protocol"
import { randomBytes } from "node:crypto"
import { afterEach, describe, expect, it } from "vitest"
import {
  ate,
  contasDeTeste,
  desligarContas,
  emparelharAparelho,
  levantarServidor,
  type ContaDeTeste,
  type ServidorDeTeste,
} from "../../../apps/server/testes/cliente-de-teste.js"
import { entradasDoCanal, shasDoPayload, TECTOS_DO_FIO_DO_HISTORICO } from "@enclave/client-core"

/**
 * History media between devices through the server's blob store (1.3.43, A-058).
 *
 * With the production signal budget (40 signals a minute, 8 KiB parts), four
 * photos of 200 KB took more than three minutes to reach a newly paired phone.
 * Through the blob store each media response is one signal plus HTTP. The
 * second case turns the store off on the server: the same history still comes,
 * in parts, as before (old servers, and the fallback).
 */

const abertas: ContaDeTeste[] = []
let servidor: ServidorDeTeste | undefined
const tectosDoFio = { ...TECTOS_DO_FIO_DO_HISTORICO }

afterEach(async () => {
  desligarContas(abertas.splice(0))
  Object.assign(TECTOS_DO_FIO_DO_HISTORICO, tectosDoFio)
  await servidor?.fechar()
  servidor = undefined
})

function fotografia(corpo: string, bytes: number): Payload {
  const inline = `data:image/png;base64,${Buffer.from(randomBytes(bytes)).toString("base64")}`
  return {
    t: "message",
    id: crypto.randomUUID(),
    sentAt: Date.now(),
    body: corpo,
    attachments: [{ url: "", key: "", nonce: "", digest: "", kind: "image", name: `${corpo}.png`, mediaType: "image/png", byteLength: bytes, inline }],
    links: [],
    mentions: [],
  } as unknown as Payload
}

async function bytesDoAnexo(conta: ContaDeTeste, canal: string, corpo: string): Promise<string | null> {
  const entrada = entradasDoCanal(conta.vault.contents, canal).find((e) => e.payload["body"] === corpo)
  const sha = entrada ? shasDoPayload(entrada.payload)[0] : undefined
  const bytes = sha ? await conta.session.bytesDeMedia(sha) : null
  return bytes ? Buffer.from(bytes).toString("base64") : null
}

/** Ana and Bruno, friends, and four photos of 200 KB in their conversation. */
async function conversaComFotografias(s: ServidorDeTeste): Promise<{ ana: ContaDeTeste; dm: string; corpos: string[] }> {
  const [ana, bruno] = await contasDeTeste(s, ["Ana", "Bruno"])
  abertas.push(ana!, bruno!)
  const dm = await ana!.session.openDirect(bruno!.address)
  await ate(() => bruno!.session.channels.includes(dm), "o Bruno entra na directa")
  await ana!.session.sendFriendRequest(dm)
  await ate(() => bruno!.session.friendTies().get(ana!.address)?.link === "pedido-recebido", "o pedido chega")
  await bruno!.session.acceptFriend(dm, ana!.address)
  await ate(() => friendsOfTies(ana!.session.friendTies()).includes(bruno!.address), "amigos")
  const corpos = ["foto 1", "foto 2", "foto 3", "foto 4"]
  for (const corpo of corpos) await ana!.session.send(dm, fotografia(corpo, 200_000))
  await ana!.session.flush()
  bruno!.session.disconnect()
  return { ana: ana!, dm, corpos }
}

/** Production signal budget; only the clocks of the history thread go faster. */
function relogiosRapidos(): void {
  Object.assign(TECTOS_DO_FIO_DO_HISTORICO, {
    passoMs: 200,
    esperaDaRespostaMs: 3_000,
    esperaDoInventarioMs: 3_000,
    primeiraReposicaoMs: 1_000,
    intervaloDaReposicaoMs: 1_000,
  })
}

describe("history media through the blob store", () => {
  it("a newly paired phone gets four 200 KB photos in under a minute, with the production signal budget", async () => {
    servidor = await levantarServidor()
    relogiosRapidos()
    const { ana, dm, corpos } = await conversaComFotografias(servidor)
    const sinaisAntes = ana.session.estatisticasDoHistorico.enviados

    const inicio = Date.now()
    const telemovel = await emparelharAparelho(ana)
    abertas.push(telemovel)
    await ate(() => telemovel.vault.contents.historico?.plano === undefined && telemovel.vault.contents.historico?.inicial === undefined, "o histórico chega", 60_000)
    const duracao = Date.now() - inicio

    for (const corpo of corpos) {
      const daAna = await bytesDoAnexo(ana, dm, corpo)
      expect(daAna).not.toBeNull()
      expect(await bytesDoAnexo(telemovel, dm, corpo)).toBe(daAna)
    }
    expect(telemovel.session.estatisticasDoHistorico.blobsRecebidos).toBeGreaterThanOrEqual(1)
    expect(ana.session.estatisticasDoHistorico.blobsEnviados).toBeGreaterThanOrEqual(1)
    expect(telemovel.session.estatisticasDoHistorico.blobsFalhados).toBe(0)
    // About 1.1 MB of base64: 135 parts of 8 KiB on the old path. Here a handful of signals.
    const sinais = ana.session.estatisticasDoHistorico.enviados - sinaisAntes
    expect(sinais).toBeLessThan(40)
    expect(duracao).toBeLessThan(60_000)
  }, 180_000)

  it("with the store off on the server, the same history comes in parts (fallback)", async () => {
    servidor = await levantarServidor({ blobs: { ligado: false, tectos: {} }, sinal: { porMinutoPorLigacao: 100_000, bytesPorCanalPorMinuto: 1024 * 1024 * 1024 } })
    relogiosRapidos()
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { sinaisPorMinuto: 50_000 })
    const { ana, dm, corpos } = await conversaComFotografias(servidor)
    const telemovel = await emparelharAparelho(ana)
    abertas.push(telemovel)
    await ate(() => telemovel.vault.contents.historico?.plano === undefined && telemovel.vault.contents.historico?.inicial === undefined, "o histórico chega", 120_000)
    for (const corpo of corpos) expect(await bytesDoAnexo(telemovel, dm, corpo)).toBe(await bytesDoAnexo(ana, dm, corpo))
    expect(telemovel.session.estatisticasDoHistorico.blobsRecebidos).toBe(0)
    expect(ana.session.estatisticasDoHistorico.blobsEnviados).toBe(0)
  }, 180_000)
})
