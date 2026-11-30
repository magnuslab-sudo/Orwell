import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ate, cabecalhoDe, doisAparelhos, mensagem, tectosRapidos, type Aparelho } from "../../testes/two-devices-history.js"
import type { StoredChatMessage } from "../vault.js"
import { TECTOS_DO_FIO_DO_HISTORICO } from "./historico.js"

/**
 * The deadline of the history between devices when the account channel is not trusted
 * (27/11/2026): no account group, a revoked leaf, no manifest, a leaf not in the manifest.
 *
 * Before, the step returned at the `contaPronta` gate, before the deadline. The plan never
 * stopped: "Getting the history" and "Chat history is syncing" stayed forever, and members'
 * history stayed blocked behind it.
 */

function no(canal: string, seq: number): StoredChatMessage {
  return { ...mensagem(seq), payload: { ...mensagem(seq).payload, id: `${canal}${seq}` } }
}

/** A channel whose first page carries a large icon, so its response has many parts. */
function umCanalGrande(a: Aparelho, b: Aparelho): void {
  a.contents.history["!grande"] = [1, 2, 3, 4, 5, 6, 7].map((seq) => ({ ...no("!grande", seq), at: 9_000 + seq }))
  a.contents.history["!depois"] = [no("!depois", 1), no("!depois", 2)]
  const icone = Buffer.from(crypto.getRandomValues(new Uint8Array(30_000))).toString("base64")
  a.contents.spaceMeta["!grande"] = { at: 1, payload: { t: "space.meta", name: "Grande", icon: `data:image/png;base64,${icone}` } }
  b.contents.historico = { inicial: { desde: Date.now() } }
}

/** The large page never arrives: the sibling stays, and stays silent on it. */
const grande = (sinal: string): boolean => {
  const c = cabecalhoDe(sinal)
  return c?.k === "hr" && (c.n ?? 0) >= 10
}

describe("the history deadline with an untrusted account channel", () => {
  let tectos: { repor: () => void }
  let fio: typeof TECTOS_DO_FIO_DO_HISTORICO
  beforeEach(() => {
    tectos = tectosRapidos()
    fio = { ...TECTOS_DO_FIO_DO_HISTORICO }
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { desistirAposMs: 1_500, progressStepMs: 1_000 })
  })
  afterEach(() => {
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, fio)
    tectos.repor()
  })

  it("untrusted account channel ends the bar with a reason", async () => {
    const { a, b } = doisAparelhos((sinal, de) => de === a && grande(sinal))
    umCanalGrande(a, b)
    a.h.aoLigar()
    b.h.aoLigar()
    // The plan runs, then the account channel is no longer trusted (a revoked leaf, no manifest).
    expect(await ate(() => b.contents.historico?.plano !== undefined, 5_000)).toBe(true)
    b.porta.contaPronta = async () => false
    const parou = await ate(() => b.contents.historico?.plano?.parado !== undefined, 4 * TECTOS_DO_FIO_DO_HISTORICO.desistirAposMs)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(parou).toBe(true)
    expect(b.contents.historico?.plano?.parado?.razao).toBeDefined()
    expect(b.eventos.some((e) => !e.aTrazer && e.razao !== undefined)).toBe(true)
  }, 20_000)

  /*
    Review of 1.3.37: with no account group there are no leaves to count, and the
    deadline took that as "no other device": it deleted the plan and the
    "initial" mark for good, and a newly linked device not yet welcomed never
    fetched its history. It stops, and can resume.
  */
  it("no account group: the plan stops resumably, and is not deleted", async () => {
    const { a, b } = doisAparelhos((sinal, de) => de === a && grande(sinal))
    umCanalGrande(a, b)
    a.h.aoLigar()
    b.h.aoLigar()
    expect(await ate(() => b.contents.historico?.plano !== undefined, 5_000)).toBe(true)
    b.porta.contaPronta = async () => false
    b.porta.folhasDaConta = () => []
    const parou = await ate(() => b.contents.historico?.plano?.parado !== undefined, 4 * TECTOS_DO_FIO_DO_HISTORICO.desistirAposMs)
    await new Promise((resolve) => setTimeout(resolve, TECTOS_DO_FIO_DO_HISTORICO.desistirAposMs))
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(parou).toBe(true)
    expect(b.contents.historico?.plano).toBeDefined()
    expect(b.contents.historico?.inicial).toBeDefined()
  }, 20_000)

  it("a newly linked device not yet welcomed keeps its initial mark past the deadline", async () => {
    const { a, b } = doisAparelhos(() => false)
    b.contents.historico = { inicial: { desde: Date.now() } }
    b.porta.contaPronta = async () => false
    b.porta.folhasDaConta = () => []
    b.h.aoLigar()
    await new Promise((resolve) => setTimeout(resolve, 3 * TECTOS_DO_FIO_DO_HISTORICO.desistirAposMs))
    b.h.aoDesligar()
    a.h.aoDesligar()
    expect(b.contents.historico?.inicial).toBeDefined()
  }, 20_000)
})
