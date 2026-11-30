import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ate, cabecalhoDe, doisAparelhos, mensagem, tectosRapidos, type Aparelho } from "../../testes/two-devices-history.js"
import { entradasDoCanal, type StoredChatMessage } from "../vault.js"

/**
 * The top-up between paired devices (A-010, 27/11/2026).
 *
 * The audit: the top-up started 15 s after connect, while server catch-up still
 * ran, and paged every channel that differed from its start. A phone one line
 * behind in 100 channels showed "Getting the history: X of 40000 messages".
 */

function no(canal: string, seq: number): StoredChatMessage {
  return { ...mensagem(seq), payload: { ...mensagem(seq).payload, id: `${canal}${seq}` } }
}

const CANAIS = 100
const LINHAS = 10

/** `a` has every line; `b` misses the newest line of each channel. */
function umaLinhaAtras(a: Aparelho, b: Aparelho): void {
  for (let i = 0; i < CANAIS; i++) {
    const c = `!c${i}`
    a.contents.history[c] = Array.from({ length: LINHAS }, (_, k) => no(c, k + 1))
    b.contents.history[c] = Array.from({ length: LINHAS - 1 }, (_, k) => no(c, k + 1))
  }
}

/** The `hi` signals this device sent. */
function contarHi(ap: Aparelho): { n: number } {
  const contagem = { n: 0 }
  const enviar = ap.porta.enviarSinal
  ap.porta.enviarSinal = (sinal, ref) => {
    if (cabecalhoDe(sinal)?.k === "hi") contagem.n += 1
    enviar(sinal, ref)
  }
  return contagem
}

describe("top-up between paired devices", () => {
  let tectos: { repor: () => void }
  beforeEach(() => {
    tectos = tectosRapidos()
  })
  afterEach(() => tectos.repor())

  it("no hi while recovery runs", async () => {
    const { a, b } = doisAparelhos(() => false)
    umaLinhaAtras(a, b)
    let recuperado = false
    b.porta.recuperacaoAcabou = () => recuperado
    const his = contarHi(b)
    a.h.aoLigar()
    b.h.aoLigar()
    try {
      // Many times `primeiraReposicaoMs`, and the sibling's own `hi` came meanwhile.
      await ate(() => false, 600)
      expect(his.n).toBe(0)
      expect(b.contents.historico?.plano).toBeUndefined()
      recuperado = true
      expect(await ate(() => his.n > 0, 2_000)).toBe(true)
      await ate(() => false, 300)
      expect(his.n).toBe(1)
    } finally {
      a.h.aoDesligar()
      b.h.aoDesligar()
    }
  }, 10_000)

  it("a channel one line behind costs one inventory, not the whole channel", async () => {
    const { a, b } = doisAparelhos(() => false)
    umaLinhaAtras(a, b)
    // Server catch-up delivers the missing lines right after the plan was made.
    const gravar = b.porta.gravar
    let curado = false
    b.porta.gravar = (mudar) => {
      gravar(mudar)
      if (curado || !b.contents.historico?.plano) return
      curado = true
      for (let i = 0; i < CANAIS; i++) b.contents.history[`!c${i}`]?.push(no(`!c${i}`, LINHAS))
    }
    a.h.aoLigar()
    b.h.aoLigar()
    try {
      expect(await ate(() => curado && b.contents.historico?.plano === undefined, 8_000)).toBe(true)
    } finally {
      a.h.aoDesligar()
      b.h.aoDesligar()
    }
    // No page request at all; only the media list.
    expect(b.h.estatisticas.pedidos).toBeLessThanOrEqual(1)
    // The bar never counted the whole channels (100 x 10 = 1000).
    expect(Math.max(0, ...b.eventos.map((e) => e.total))).toBeLessThan(200)
    // The other direction: `a` holds everything, so it pages nothing from `b`.
    expect(a.h.estatisticas.pedidos).toBeLessThanOrEqual(1)
  }, 15_000)

  it("a channel still missing a line after catch-up is still paged", async () => {
    const { a, b } = doisAparelhos(() => false)
    umaLinhaAtras(a, b)
    const gravar = b.porta.gravar
    let curado = false
    b.porta.gravar = (mudar) => {
      gravar(mudar)
      if (curado || !b.contents.historico?.plano) return
      curado = true
      // Every channel but `!c7` heals.
      for (let i = 0; i < CANAIS; i++) if (i !== 7) b.contents.history[`!c${i}`]?.push(no(`!c${i}`, LINHAS))
    }
    a.h.aoLigar()
    b.h.aoLigar()
    try {
      expect(await ate(() => curado && b.contents.historico?.plano === undefined, 8_000)).toBe(true)
    } finally {
      a.h.aoDesligar()
      b.h.aoDesligar()
    }
    expect(entradasDoCanal(b.contents, "!c7")).toHaveLength(LINHAS)
    // Pages of `!c7` only (10 lines at 5 a page), and the media list.
    expect(b.h.estatisticas.pedidos).toBeLessThanOrEqual(4)
  }, 15_000)

  /*
    Review of 1.3.36 (S4): the early close compared the conversation only. A
    channel whose conversation matched but whose state log differed (a post, a
    redaction) was closed, and never fetched again.
  */
  it("a channel whose conversation matches but whose state log differs is still fetched", async () => {
    const { a, b } = doisAparelhos(() => false)
    const c = "!estado"
    a.contents.history[c] = Array.from({ length: LINHAS }, (_, k) => no(c, k + 1))
    b.contents.history[c] = Array.from({ length: LINHAS }, (_, k) => no(c, k + 1))
    a.contents.estadoDoCanal ??= {}
    a.contents.estadoDoCanal[c] = [{ seq: LINHAS + 1, sender: "@a:x", at: 2_000, payload: { t: "redact", id: "r1", target: `${c}3`, redactedAt: 2_000 } }]
    a.h.aoLigar()
    b.h.aoLigar()
    try {
      expect(await ate(() => (b.contents.estadoDoCanal?.[c] ?? []).some((e) => e.payload.t === "redact"), 8_000)).toBe(true)
    } finally {
      a.h.aoDesligar()
      b.h.aoDesligar()
    }
  }, 15_000)
})
