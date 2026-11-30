import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { acabou, ate, cabecalhoDe, doisAparelhos, imagem, mensagem, recarregar, tectosRapidos, type Aparelho } from "../../testes/two-devices-history.js"
import { TECTOS_DO_FIO_DO_HISTORICO } from "./historico.js"

/**
 * Each media item has a bounded wait (25/11/2026, field report on 1.3.31).
 *
 * A phone showed "Getting the files: 1 of 4." for good. A large item (a video)
 * takes minutes at the signal budget. When the sibling forgets the session
 * mid-item (a phone in the background, a reload, a memory kill), the item
 * starts again from part 0, and that never counted as a failure: every part
 * was progress, so the deadline never came, and the item was asked forever.
 * The items in the same request waited behind it.
 *
 * Now the online time spent on a request is charged to the item that leads it.
 * At `mediaItemWaitMs` the item leaves as lost, and the next one starts. An item
 * that waited before goes alone, so it holds no other item.
 */
function inlineDe(ap: Aparelho, seq: number): unknown {
  const entrada = ap.contents.history["!dm"]?.find((e) => e.seq === seq)
  return (entrada?.payload["attachments"] as Record<string, unknown>[] | undefined)?.[0]?.["inline"]
}

/**
 * Two devices where the big photo never finishes: its part 5 never comes, and the
 * sibling then reloads (it forgets the session: `hx` without the request, which
 * never counts as a failure). `tambemB` reloads this device too, every other time.
 */
function semFim(tambemB: boolean, comPequena: boolean): { a: Aparelho; b: Aparelho } {
  const vistos = new Set<string>()
  let vezes = 0
  const par = doisAparelhos((sinal, de) => {
    const c = cabecalhoDe(sinal)
    if (de !== par.a || c?.k !== "hr" || (c.n ?? 0) < 10 || (c.i ?? 0) < 5) return false
    if (c.id && !vistos.has(c.id)) {
      vistos.add(c.id)
      setTimeout(() => {
        recarregar(par.a)
        if (tambemB && vezes++ % 2 === 0) recarregar(par.b)
      }, 0)
    }
    return true
  })
  const { a, b } = par
  a.contents.history["!dm"] = [
    mensagem(1),
    mensagem(2, { attachments: [imagem("g.png", 22_500)] }),
    ...(comPequena ? [mensagem(3, { attachments: [imagem("p.png", 1_500)] })] : []),
  ]
  b.contents.historico = { inicial: { desde: Date.now() } }
  return par
}

describe("a media item has a bounded wait", () => {
  let tectos: { repor: () => void }
  beforeEach(() => {
    tectos = tectosRapidos()
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { mediaItemWaitMs: 1_500 })
  })
  afterEach(() => tectos.repor())

  it("the sibling forgets the session in the middle of the big photo, again and again: the photo is lost, the small one arrives, the bar ends", async () => {
    const { a, b } = semFim(false, true)
    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 15_000)
    const ultimo = b.eventos.filter((e) => e.aTrazer).at(-1)
    const final = b.eventos.at(-1)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(fim).toBe(true)
    expect(b.h.estatisticas.mediaPerdida).toBe(1)
    expect(ultimo?.media).toEqual({ feitas: 2, total: 2, perdidas: 1 })
    expect(final).toMatchObject({ aTrazer: false, ficheirosPerdidos: 1, razao: "ilegiveis" })
    expect(inlineDe(b, 3)).toBeTypeOf("string")
    expect(inlineDe(b, 2)).toBeUndefined()
  }, 20_000)

  it("the wait survives a reload of this device: the time already spent counts", async () => {
    const { a, b } = semFim(true, false)
    a.h.aoLigar()
    b.h.aoLigar()
    const fim = await ate(() => acabou(b), 15_000)
    a.h.aoDesligar()
    b.h.aoDesligar()
    expect(fim).toBe(true)
    expect(b.eventos.at(-1)).toMatchObject({ aTrazer: false, ficheirosPerdidos: 1, razao: "ilegiveis" })
  }, 20_000)
})
