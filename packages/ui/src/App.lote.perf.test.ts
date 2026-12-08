import { describe, expect, it } from "vitest"
import { appendBounded, juntarLote } from "./App.js"
import type { ChatMessage } from "./types.js"
import { juntarCopiaAoVivo } from "./lib/mesmaMensagem.js"

/**
 * A catch-up batch must not rescan the whole all-channel list once per message
 * (audit A-025). The batch works on the lines of its own channels, and the result
 * stays the same as adding the messages one by one.
 */

const umaAUma = (antes: ChatMessage[], lote: readonly ChatMessage[], tectoDe: (channel: string) => number = () => 400): ChatMessage[] =>
  lote.reduce((lista, m) => juntarCopiaAoVivo(lista, m) ?? appendBounded(lista, m, tectoDe(m.channel)), antes)

const canal = (c: number): string => `!c${c}:casa.pt`

const mensagem = (c: number, seq: number, id: string, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    channel: canal(c),
    seq,
    sender: "@ana:casa.pt",
    payload: { t: "message", id, body: id, sentAt: seq, attachments: [], mentions: [], links: [] },
    ...extra,
  }) as unknown as ChatMessage

const estado = (c: number, seq: number): ChatMessage =>
  ({ channel: canal(c), seq, sender: "@ana:casa.pt", payload: { t: "role.assign", subject: `@p${seq}:casa.pt`, roles: [], assignedAt: seq } }) as unknown as ChatMessage

const voto = (c: number, seq: number, alvo: string): ChatMessage =>
  ({ channel: canal(c), seq, sender: `@v${seq}:casa.pt`, payload: { t: "post.reaction", id: `v${seq}`, target: alvo, vote: 0 } }) as unknown as ChatMessage

/** A small deterministic generator, so a failure can be replayed. */
function gerador(semente: number): () => number {
  let s = semente >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** `canais` channels with `porCanal` lines each, interleaved as the seed builds them. */
function listaGlobal(canais: number, porCanal: number): ChatMessage[] {
  const lista: ChatMessage[] = []
  for (let i = 0; i < porCanal; i++) for (let c = 0; c < canais; c++) lista.push(mensagem(c, i, `m${c}-${i}`))
  return lista
}

describe("juntarLote, catch-up cost (A-025)", () => {
  it("does not scan the whole list once per message of a 100-message batch", () => {
    // Every scan of the list reads `channel` of each line. Count those reads.
    let leituras = 0
    const antes = listaGlobal(100, 400).map((linha) => {
      const { channel, ...resto } = linha
      const contada = Object.create({
        get channel() {
          leituras += 1
          return channel
        },
      }) as ChatMessage
      return Object.assign(contada, resto)
    }) // N = 40,000 across 100 channels
    const lote = Array.from({ length: 100 }, (_, i) => mensagem(7, 10_000 + i, `nova${i}`))
    leituras = 0
    const resultado = juntarLote(antes, lote)
    const doLote = leituras
    // One pass over the list, then work on the 400 lines of the batch's channel only.
    // The old reducer scanned all 40,000 lines several times per message: over 4,000,000 reads.
    expect(doLote).toBeLessThanOrEqual(10 * antes.length)
    // The one-by-one reference runs on the same lines without the counting getter: through it, the
    // reference alone took 2.5 s of the test (13x the plain list), past the time limit under load.
    // Each line is compared whole, `channel` included (the counted lines keep it on their prototype).
    const linha = (m: ChatMessage): ChatMessage => ({ ...m, channel: m.channel })
    expect(resultado.map(linha)).toEqual(umaAUma(listaGlobal(100, 400), lote).map(linha))
  })

  it("gives the same list as one by one, for mixed channels, out-of-order seqs, own sends, copies and caps", () => {
    for (let semente = 1; semente <= 40; semente++) {
      const r = gerador(semente)
      const canais = 6
      const antes: ChatMessage[] = []
      for (let i = 0; i < 600; i++) {
        const c = Math.floor(r() * canais)
        const seq = i * 3
        const tipo = r()
        if (tipo < 0.15) antes.push(estado(c, seq))
        else if (tipo < 0.2) antes.push(mensagem(c, -1, `nossa${i}`, { apos: seq - 1 } as Partial<ChatMessage>))
        else antes.push(mensagem(c, seq, `a${i}`))
      }
      const lote: ChatMessage[] = []
      for (let i = 0; i < 80; i++) {
        const c = Math.floor(r() * canais)
        const tipo = r()
        // Seqs inside the old range, so some arrivals go before lines already there.
        const seq = Math.floor(r() * 2_400)
        if (tipo < 0.15) lote.push(estado(c, seq))
        else if (tipo < 0.25) lote.push(mensagem(c, -1, `envio${i}`))
        else if (tipo < 0.35 && antes.length > 0) {
          // The server copy of a line already in memory, sometimes with more media bytes.
          const velha = antes[Math.floor(r() * antes.length)] as ChatMessage
          if (velha.payload.t !== "message") continue
          const anexos = r() < 0.5 ? [{ ref: "x", size: 10, mime: "image/png", bytes: "AAAA" }] : []
          lote.push({ ...velha, seq: velha.seq >= 0 ? velha.seq : seq, payload: { ...velha.payload, attachments: anexos } } as ChatMessage)
        } else if (tipo < 0.4 && lote.length > 0) {
          // A repeat inside the same batch.
          lote.push({ ...(lote[Math.floor(r() * lote.length)] as ChatMessage) })
        } else lote.push(mensagem(c, seq, `b${semente}-${i}`))
      }
      // Small and different caps per channel, so the trim runs inside the batch.
      const tectoDe = (channel: string): number => 60 + (channel.length % 3) * 20 + (channel.charCodeAt(2) % 4) * 5
      expect(juntarLote(antes, lote, tectoDe), `seed ${semente}`).toEqual(umaAUma(antes, lote, tectoDe))
    }
  })

  it("keeps the vote bound of a channel as one by one does", () => {
    const antes: ChatMessage[] = [mensagem(1, 0, "p")]
    for (let i = 1; i <= 5_000; i++) antes.push(voto(1, i, "p"))
    antes.push(mensagem(2, 1, "outra"))
    const lote = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? mensagem(2, 100 + i, `o${i}`) : voto(1, 6_000 + i, "p")))
    expect(juntarLote(antes, lote)).toEqual(umaAUma(antes, lote))
  })

  it("returns the same list when the batch only repeats lines already there", () => {
    const antes = listaGlobal(3, 5)
    const lote = [antes[4] as ChatMessage, antes[7] as ChatMessage]
    expect(juntarLote(antes, lote)).toBe(antes)
  })
})
