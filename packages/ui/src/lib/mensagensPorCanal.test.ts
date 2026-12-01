import { describe, expect, it } from "vitest"
import { appendBounded, confirmarNaMemoria, juntarLote, juntarPaginaDoIrmao, keyOf, lugarPorSeq } from "../App.js"
import { juntarCopiaAoVivo } from "./mesmaMensagem.js"
import type { ChatMessage } from "../types.js"
import { deLista, doCanal, juntarLotePorCanal, type PassosDoLote, mudarCanal, porNoInicio, semCanal, SEM_MENSAGENS, todas, type MensagensPorCanal } from "./mensagensPorCanal.js"

/**
 * The per-channel memory (A-086) must give exactly the flat list the old code
 * built, for every change the interface makes, and a batch must copy only the
 * channels it touches.
 */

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

function gerador(semente: number): () => number {
  let s = semente >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function listaGlobal(canais: number, porCanal: number): ChatMessage[] {
  const lista: ChatMessage[] = []
  for (let i = 0; i < porCanal; i++) for (let c = 0; c < canais; c++) lista.push(mensagem(c, i, `m${c}-${i}`))
  return lista
}

const passos = (tectoDe: (channel: string) => number = () => 400): PassosDoLote => ({
  copia: juntarCopiaAoVivo,
  lugar: lugarPorSeq,
  acrescentar: appendBounded,
  tectoDe,
  plano: (lista, lote) => juntarLote(lista, lote, tectoDe),
})

describe("mensagensPorCanal (A-086)", () => {
  it("a batch into one channel of 100 x 400 reads and copies only that channel", () => {
    // Every line of the other channels counts its reads of `channel`, the field every scan reads.
    let leiturasDeOutros = 0
    const contada = (linha: ChatMessage): ChatMessage => {
      if (linha.channel === canal(7)) return linha
      const { channel, ...resto } = linha
      const sonda = Object.create({
        get channel() {
          leiturasDeOutros += 1
          return channel
        },
      }) as ChatMessage
      return Object.assign(sonda, resto)
    }
    const flat0 = listaGlobal(100, 400).map(contada) // 40,000 lines
    const porCanal0 = deLista(flat0)
    const lote = (k: number, n: number): ChatMessage[] => Array.from({ length: n }, (_, i) => mensagem(7, 10_000 + k * 1_000 + i, `n${k}-${i}`))

    leiturasDeOutros = 0
    const flat1 = juntarLote(flat0, lote(0, 200))
    const doPlano = leiturasDeOutros
    leiturasDeOutros = 0
    const porCanal1 = juntarLotePorCanal(porCanal0, lote(0, 200), passos())
    const porCanal = leiturasDeOutros
    console.log(`A-086 reads of other channels' lines for one batch: flat ${doPlano}, per channel ${porCanal}`)
    // The flat list reads every line of every channel on each batch; per channel, none.
    expect(doPlano).toBeGreaterThanOrEqual(39_600)
    expect(porCanal).toBe(0)
    for (const [c, { linhas }] of porCanal0.canais) if (c !== canal(7)) expect(doCanal(porCanal1, c)).toBe(linhas)
    expect(doCanal(porCanal1, canal(7))).not.toBe(doCanal(porCanal0, canal(7)))
    expect(todas(porCanal1)).toEqual(flat1)

    // The live frame: a few messages at a time.
    let plano = flat1
    let estado = porCanal1
    let t = performance.now()
    for (let k = 1; k <= 200; k++) plano = juntarLote(plano, lote(k, 5))
    const msPlano = (performance.now() - t) / 200
    t = performance.now()
    for (let k = 1; k <= 200; k++) estado = juntarLotePorCanal(estado, lote(k, 5), passos())
    const msPorCanal = (performance.now() - t) / 200
    console.log(`A-086 live batch of 5 into 1 of 100 channels x 400: flat ${msPlano.toFixed(3)} ms, per channel ${msPorCanal.toFixed(3)} ms`)
    expect(todas(estado)).toEqual(plano)
  })

  it("gives the old flat list after random batches, echoes, pages, seeds and removals", () => {
    for (let semente = 1; semente <= 60; semente++) {
      const r = gerador(semente)
      const canais = 5
      const inicio: ChatMessage[] = []
      for (let i = 0; i < 200; i++) {
        const c = Math.floor(r() * canais)
        const tipo = r()
        if (tipo < 0.15) inicio.push(estado(c, i * 3))
        else if (tipo < 0.25) inicio.push(mensagem(c, -1, `nossa${i}`, { apos: i * 3 - 1 } as Partial<ChatMessage>))
        else inicio.push(mensagem(c, i * 3, `a${i}`))
      }
      let flat = inicio
      let porCanal: MensagensPorCanal = r() < 0.5 ? deLista(inicio) : juntarLotePorCanal(SEM_MENSAGENS, inicio, passos(() => 10_000))
      if (porCanal !== SEM_MENSAGENS && r() >= 0.5) expect(todas(porCanal)).toEqual(inicio)
      flat = todas(porCanal)
      const tectoDe = (channel: string): number => 40 + (channel.charCodeAt(2) % 4) * 10
      for (let passo = 0; passo < 40; passo++) {
        const op = r()
        const c = Math.floor(r() * canais)
        if (op < 0.45) {
          const lote: ChatMessage[] = []
          const n = 1 + Math.floor(r() * 30)
          for (let i = 0; i < n; i++) {
            const cc = Math.floor(r() * canais)
            const tipo = r()
            const seq = Math.floor(r() * 900)
            if (tipo < 0.15) lote.push(estado(cc, seq))
            else if (tipo < 0.3) lote.push(mensagem(cc, -1, `envio${semente}-${passo}-${i}`))
            else if (tipo < 0.4 && flat.length > 0) {
              const velha = flat[Math.floor(r() * flat.length)] as ChatMessage
              if (velha.payload.t !== "message") continue
              const anexos = r() < 0.5 ? [{ ref: "x", size: 10, mime: "image/png", bytes: "AAAA" }] : []
              lote.push({ ...velha, seq: velha.seq >= 0 ? velha.seq : seq, payload: { ...velha.payload, attachments: anexos } } as ChatMessage)
            } else if (tipo < 0.45 && lote.length > 0) lote.push({ ...(lote[Math.floor(r() * lote.length)] as ChatMessage) })
            else lote.push(mensagem(cc, seq, `b${semente}-${passo}-${i}`))
          }
          flat = juntarLote(flat, lote, tectoDe)
          porCanal = juntarLotePorCanal(porCanal, lote, passos(tectoDe))
        } else if (op < 0.6) {
          const nossas = flat.filter((m) => m.channel === canal(c) && m.seq < 0 && m.payload.t === "message")
          if (nossas.length === 0) continue
          const alvo = nossas[Math.floor(r() * nossas.length)] as ChatMessage
          const eco = { channel: canal(c), id: alvo.payload.id as string, seq: Math.floor(r() * 1_000) }
          flat = confirmarNaMemoria(flat, eco)
          porCanal = mudarCanal(porCanal, canal(c), (linhas) => confirmarNaMemoria(linhas, eco))
        } else if (op < 0.75) {
          const pagina = Array.from({ length: 1 + Math.floor(r() * 12) }, (_, i) =>
            r() < 0.3 && flat.length > 0 ? (flat[Math.floor(r() * flat.length)] as ChatMessage) : mensagem(c, Math.floor(r() * 300), `p${semente}-${passo}-${i}`),
          ).filter((m) => m.channel === canal(c))
          const vistas = new Set(flat.filter((m) => m.channel === canal(c)).map(keyOf))
          const novas = pagina.filter((m) => !vistas.has(keyOf(m)))
          if (novas.length > 0) flat = [...novas, ...flat]
          porCanal = porNoInicio(porCanal, canal(c), pagina, keyOf)
        } else if (op < 0.92) {
          const doCofre: ChatMessage[] = []
          for (const m of flat) if (m.channel === canal(c) && r() < 0.5) doCofre.push(r() < 0.3 ? { ...m, payload: { ...m.payload, attachments: [{ ref: `r${passo}` }] } } as ChatMessage : m)
          for (let i = 0; i < 6; i++) doCofre.push(mensagem(c, Math.floor(r() * 1_200), `s${semente}-${passo}-${i}`))
          const tecto = tectoDe(canal(c))
          flat = juntarPaginaDoIrmao(flat, canal(c), doCofre, tecto)?.lista ?? flat
          porCanal = mudarCanal(porCanal, canal(c), (linhas) => juntarPaginaDoIrmao(linhas, canal(c), doCofre, tecto)?.lista ?? linhas, { noInicio: true })
        } else {
          flat = flat.filter((m) => m.channel !== canal(c))
          porCanal = semCanal(porCanal, canal(c))
        }
        expect(todas(porCanal), `seed ${semente} step ${passo}`).toEqual(flat)
      }
    }
  })

  it("renumbers when many lines go right before the same line, and keeps the order", () => {
    let flat: ChatMessage[] = [mensagem(1, -1, "nossa", { apos: 0 } as Partial<ChatMessage>), mensagem(2, 5, "outra")]
    let porCanal = deLista(flat)
    // Each arrival has a smaller seq than our unechoed send: it goes right before it, again and again.
    for (let i = 0; i < 200; i++) {
      const lote = [mensagem(1, 1_000 - i, `antes${i}`), mensagem(2, 10 + i, `o${i}`)]
      flat = juntarLote(flat, lote, () => 10_000)
      porCanal = juntarLotePorCanal(porCanal, lote, passos(() => 10_000))
    }
    expect(todas(porCanal)).toEqual(flat)
  })

  it("keeps the value when nothing changed", () => {
    const porCanal = deLista(listaGlobal(3, 5))
    const repetidas = [doCanal(porCanal, canal(1))[2] as ChatMessage]
    expect(juntarLotePorCanal(porCanal, repetidas, passos())).toBe(porCanal)
    expect(todas(porCanal)).toBe(todas(porCanal))
  })
})
