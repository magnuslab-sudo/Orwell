import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ate, cabecalhoDe, doisAparelhos, mensagem, morrerSujo, recarregar, tectosRapidos, type Aparelho } from "../../testes/two-devices-history.js"
import type { StoredChatMessage } from "../vault.js"
import { TECTOS_DO_FIO_DO_HISTORICO } from "./historico.js"

/**
 * The deadline of the history between devices (27/11/2026), for pages that die with no
 * clean shutdown.
 *
 * A phone page that WebKit kills every few seconds never runs `aoDesligar`. Before, the time
 * with no progress went into the vault only every `progressStepMs`, so a page that lived less
 * than that kept nothing, and each life started the deadline from 0. The bar "Getting the
 * history" stayed forever, and members' history stayed blocked behind it.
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

const parado = (b: Aparelho): boolean => b.contents.historico?.plano?.parado !== undefined

describe("the history deadline with pages that die", () => {
  let tectos: { repor: () => void }
  let fio: typeof TECTOS_DO_FIO_DO_HISTORICO
  beforeEach(() => {
    tectos = tectosRapidos()
    fio = { ...TECTOS_DO_FIO_DO_HISTORICO }
    // Scaled: a deadline of 1.5 s, a vault write of the stall every 1 s.
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { desistirAposMs: 1_500, progressStepMs: 1_000 })
  })
  afterEach(() => {
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, fio)
    tectos.repor()
  })

  /** Lives of `vidaMs` until the plan stops or `ateMs` pass. Returns how long it took, or null. */
  async function vidas(b: Aparelho, morrer: (b: Aparelho) => void, vidaMs: number, ateMs: number): Promise<number | null> {
    const t = Date.now()
    while (Date.now() - t < ateMs) {
      if (await ate(() => parado(b), vidaMs)) return Date.now() - t
      morrer(b)
    }
    return null
  }

  it("control: clean reloads every half step still reach the deadline", async () => {
    const { a, b } = doisAparelhos((sinal, de) => de === a && grande(sinal))
    umCanalGrande(a, b)
    a.h.aoLigar()
    b.h.aoLigar()
    const levou = await vidas(b, recarregar, TECTOS_DO_FIO_DO_HISTORICO.progressStepMs / 2, 15_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(levou).not.toBeNull()
    // The reason depends on whether the sibling answered in the last life: it is judged again at each step.
    expect(["irmao-calado", "sem-irmao"]).toContain(b.contents.historico?.plano?.parado?.razao)
  }, 20_000)

  it("a receiver killed every half step, with no clean shutdown, still reaches the deadline (dirty kills still end the bar)", async () => {
    const { a, b } = doisAparelhos((sinal, de) => de === a && grande(sinal))
    umCanalGrande(a, b)
    a.h.aoLigar()
    b.h.aoLigar()
    const levou = await vidas(b, morrerSujo, TECTOS_DO_FIO_DO_HISTORICO.progressStepMs / 2, 15_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    // Before: 10 times the deadline and more, and no stop.
    expect(levou).not.toBeNull()
    // The stall starts when the other channel has come: well within 4 deadlines.
    expect(levou!).toBeLessThan(4 * TECTOS_DO_FIO_DO_HISTORICO.desistirAposMs)
    expect(["irmao-calado", "sem-irmao"]).toContain(b.contents.historico?.plano?.parado?.razao)
    // The stop leaves no stall time behind.
    expect(b.contents.historico?.semProgressoMs).toBeUndefined()
  }, 20_000)

  it("time between a dirty kill and the next start counts for one progress step at most", async () => {
    // The sibling never answers: the fresh device waits with nothing (the "initial" mark).
    const { a, b } = doisAparelhos((_sinal, de) => de === a)
    a.h.aoLigar()
    // The last life was killed one hour ago, 100 ms into a stall.
    b.contents.historico = { inicial: { desde: Date.now() }, semProgressoMs: 100, semProgressoAte: Date.now() - 60 * 60_000 }
    b.h.aoLigar()
    // 100 ms + one step (1 s) + 200 ms is under the 1.5 s deadline: no stop yet.
    await ate(() => false, 200)
    const cedo = b.contents.historico?.semIrmaoDesde
    // The rest of the deadline, online: it stops.
    const parou = await ate(() => b.contents.historico?.semIrmaoDesde !== undefined, 2_000)
    b.h.aoDesligar()
    a.h.aoDesligar()
    expect(cedo).toBeUndefined()
    expect(parou).toBe(true)
  })
})
