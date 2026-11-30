import { toBase64 } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { acabou, ate, cabecalhoDe, doisAparelhos, imagem, mensagem, tectosRapidos, type Aparelho } from "../../testes/two-devices-history.js"
import { entradasDoCanal, type StoredChatMessage } from "../vault.js"
import { TECTOS_DO_FIO_DO_HISTORICO, type EventoDoHistorico } from "./historico.js"

/**
 * One transfer that always finishes (23/11/2026, S9).
 *
 * The field report: a phone (a home-screen web app) showed "Getting the
 * history" from the account's other device and the bar never ended. Each
 * test here is one way the transfer could stand still for good:
 *
 * - one channel that cannot advance held every channel after it (R2S-2);
 * - a reconnection reset the deadline, and an inventory that changed nothing
 *   counted as progress (R2S-3);
 * - a silent request was counted only inside a 20 s window, in memory (B8-1);
 * - a windowed response that stopped half-way met the deadline first, and the
 *   deadline did not count it (R2S-4);
 * - a sibling that could not build a page said the channel was complete, or
 *   said nothing at all (B8-2, B8-3);
 * - with no connection, or no sibling online, the bar kept its progress text.
 */

function no(canal: string, seq: number): StoredChatMessage {
  return { ...mensagem(seq), payload: { ...mensagem(seq).payload, id: `${canal}${seq}` } }
}

/** Three channels. `!grande` is the newest (asked first) and its first page carries a large icon. */
function tresCanais(a: Aparelho, b: Aparelho): void {
  a.contents.history["!antes"] = [no("!antes", 1), no("!antes", 2), no("!antes", 3)].map((e) => ({ ...e, at: 3_000 + e.seq }))
  a.contents.history["!grande"] = [1, 2, 3, 4, 5, 6, 7].map((seq) => ({ ...no("!grande", seq), at: 9_000 + seq }))
  a.contents.history["!depois"] = [no("!depois", 1), no("!depois", 2), no("!depois", 3), no("!depois", 4)]
  const icone = toBase64(crypto.getRandomValues(new Uint8Array(30_000)))
  a.contents.spaceMeta["!grande"] = { at: 1, payload: { t: "space.meta", name: "Grande", icon: `data:image/png;base64,${icone}` } }
  b.contents.historico = { inicial: { desde: Date.now() } }
}

/** A response of many parts: only the first page of `!grande` (with its icon) is this large here. */
const grande = (sinal: string): boolean => {
  const c = cabecalhoDe(sinal)
  return c?.k === "hr" && (c.n ?? 0) >= 10
}

/** Snapshots of the vault at each event, for checks on the order things happened in. */
function aoEvento(b: Aparelho, ver: (evento: EventoDoHistorico) => void): void {
  const emitir = b.porta.emitir
  b.porta.emitir = (evento) => {
    ver(evento)
    emitir(evento)
  }
}

describe("the history transfer always ends", () => {
  let tectos: { repor: () => void }
  beforeEach(() => {
    tectos = tectosRapidos()
  })
  afterEach(() => tectos.repor())

  it("a sibling silent on one channel: the others finish first, and the bar ends", async () => {
    const { a, b } = doisAparelhos((sinal, de) => de === a && grande(sinal))
    tresCanais(a, b)
    const outrosNaSegundaFalha: number[] = []
    aoEvento(b, (evento) => {
      if (evento.pageFailure?.attempt !== 2) return
      outrosNaSegundaFalha.push(entradasDoCanal(b.contents, "!antes").length + entradasDoCanal(b.contents, "!depois").length)
    })
    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 15_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(fim).toBe(true)
    // A channel that failed goes to the end of the round: the other two came before its second failure.
    expect(outrosNaSegundaFalha[0]).toBe(7)
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: false, notReceived: 7, razao: "ilegiveis" })
  }, 20_000)

  it("a reconnection does not reset the deadline: a sibling that answers inventories and no page stops the bar, then the plan ends", async () => {
    // Every response is lost; inventories come.
    const { a, b } = doisAparelhos((sinal, de) => de === a && cabecalhoDe(sinal)?.k === "hr")
    a.contents.history["!c"] = [no("!c", 1), no("!c", 2), no("!c", 3)]
    b.contents.historico = { inicial: { desde: Date.now() } }
    // Retries never run out inside the deadline: only the deadline can stop the request.
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { tentativasPorPedido: 1_000, desistirAposMs: 1_000, retomarParadoMs: 300 })
    a.h.aoLigar()
    b.h.aoLigar()
    // The phone changes network more often than the deadline.
    const rede = setInterval(() => {
      b.h.aoDesligar()
      b.h.aoLigar()
    }, 400)
    try {
      expect(await ate(() => b.eventos.some((e) => e.razao === "irmao-calado"), 6_000)).toBe(true)
      const primeiroParado = b.eventos.findIndex((e) => e.razao === "irmao-calado")
      // An inventory that changes nothing is not progress: the bar does not come back to "Getting the history".
      await ate(() => false, 600)
      expect(b.eventos.slice(primeiroParado).some((e) => e.aTrazer && (e.notReceived ?? 0) === 0)).toBe(false)
      // And each stop counts against the page: the plan ends.
      expect(await ate(() => acabou(b), 15_000)).toBe(true)
    } finally {
      clearInterval(rede)
      a.h.aoDesligar()
      b.h.aoDesligar()
    }
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: false, notReceived: 3, razao: "ilegiveis" })
  }, 30_000)

  it("a silence is counted even when the next inventory takes longer than the inventory wait", async () => {
    // The inventory is slow to come whole: its last part is late, every time.
    const { a, b } = doisAparelhos((sinal, de) => de === a && grande(sinal))
    tresCanais(a, b)
    const porta = a.porta
    const enviar = porta.enviarSinal
    porta.enviarSinal = (sinal, ref) => {
      const c = cabecalhoDe(sinal)
      if (c?.k === "hn" && (c.n ?? 1) > 1 && c.i === (c.n ?? 1) - 1) {
        setTimeout(() => enviar(sinal, ref), TECTOS_DO_FIO_DO_HISTORICO.esperaDoInventarioMs * 2)
        return
      }
      enviar(sinal, ref)
    }
    // Many small channels: the inventory is several parts.
    for (let i = 0; i < 30; i++) a.contents.history[`!pequeno${i}`] = [no(`!pequeno${i}`, 1)]
    TECTOS_DO_FIO_DO_HISTORICO.bytesPorParte = 256
    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 20_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(fim).toBe(true)
    expect(b.h.estatisticas.pagesLost).toBe(1)
    expect(entradasDoCanal(b.contents, "!pequeno29")).toHaveLength(1)
  }, 25_000)

  it("a windowed response that stops after its first window: counted three times and dropped, and the plan ends", async () => {
    const { a, b } = doisAparelhos((sinal, de) => {
      const c = cabecalhoDe(sinal)
      return de === a && c?.k === "hr" && (c.n ?? 0) >= 10 && (c.i ?? 0) >= TECTOS_DO_FIO_DO_HISTORICO.partesPorJanela
    })
    a.contents.history["!dm"] = [mensagem(1), mensagem(2, { attachments: [imagem("g.png", 40_000)] })]
    b.contents.historico = { inicial: { desde: Date.now() } }
    // The deadline is shorter than four window waits: before, it stopped the plan with nothing counted, forever.
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { desistirAposMs: 800, retomarParadoMs: 300 })
    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 20_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(fim).toBe(true)
    expect(b.h.estatisticas.mediaPerdida).toBe(1)
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: false, ficheirosPerdidos: 1, razao: "ilegiveis" })
  }, 25_000)

  it("a sibling that cannot build a page answers with a reason: the channel ends as not received, never as complete", async () => {
    const { a, b } = doisAparelhos(() => false)
    a.contents.history["!c"] = [no("!c", 1), no("!c", 2), no("!c", 3)]
    a.contents.history["!ok"] = [no("!ok", 1)]
    a.contents.spaceMeta["!c"] = { at: 1, payload: { t: "space.meta", name: "Partido" } }
    b.contents.historico = { inicial: { desde: Date.now() } }
    // The records of `!c` cannot be read on the sibling: building the page throws.
    const armazem = a.porta.armazem
    a.porta.armazem = {
      ...armazem,
      inflar: {
        ...armazem.inflar,
        payload: async (payload, opcoes) => {
          if (payload["t"] === "space.meta") throw new Error("broken record")
          return armazem.inflar.payload(payload, opcoes)
        },
      },
    }
    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 10_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(fim).toBe(true)
    expect(entradasDoCanal(b.contents, "!ok")).toHaveLength(1)
    const failures = b.eventos.flatMap((e) => (e.pageFailure ? [e.pageFailure] : []))
    expect(failures.length).toBeGreaterThan(0)
    expect(failures.every((f) => f.reason === "refused")).toBe(true)
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: false, notReceived: 3, razao: "ilegiveis" })
  }, 15_000)

  it("no connection: the bar says it waits for one at once, and the progress comes back with the connection", async () => {
    const { a, b } = doisAparelhos(() => false)
    a.contents.history["!c"] = Array.from({ length: 12 }, (_, i) => no("!c", i + 1))
    b.contents.historico = {
      plano: { comecou: Date.now(), canais: { "!c": { total: 12, feitas: 2, cursor: 2, resumo: "x" } } },
    }
    b.h.aoLigar()
    b.h.aoDesligar()
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: false, razao: "sem-ligacao", feitas: 2, total: 12 })
    expect(b.h.estado().razao).toBe("sem-ligacao")
    b.h.aoLigar()
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: true })
    b.h.aoDesligar()
  })

  it("no sibling online and a phone that reconnects often: the bar says it waits for the other device, and resumes when it comes", async () => {
    let aLigado = false
    const { a, b } = doisAparelhos((_sinal, de) => de === a && !aLigado)
    a.contents.history["!c"] = Array.from({ length: 12 }, (_, i) => no("!c", i + 1))
    b.contents.historico = {
      plano: { comecou: Date.now(), canais: { "!c": { total: 12, feitas: 0, cursor: null, resumo: "x" } } },
    }
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { desistirAposMs: 1_000, retomarParadoMs: 300 })
    b.h.aoLigar()
    const rede = setInterval(() => {
      b.h.aoDesligar()
      b.h.aoLigar()
    }, 400)
    try {
      expect(await ate(() => b.h.estado().razao === "sem-irmao", 6_000)).toBe(true)
      expect(b.h.estado().aTrazer).toBe(false)
      // The other device comes online: the plan resumes and ends.
      aLigado = true
      a.h.aoLigar()
      expect(await ate(() => b.contents.historico?.plano === undefined, 10_000)).toBe(true)
      expect(entradasDoCanal(b.contents, "!c")).toHaveLength(12)
    } finally {
      clearInterval(rede)
      a.h.aoDesligar()
      b.h.aoDesligar()
    }
  }, 20_000)
})
