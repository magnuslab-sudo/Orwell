import { sha256 } from "@noble/hashes/sha2.js"
import { toBase64 } from "@enclave/protocol"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { acabou, ate, doisAparelhos, mensagem, tectosRapidos } from "../../testes/two-devices-history.js"
import { bytesParaBase64, type EstadoDoHistorico } from "../vault.js"
import { planoDeTextoACorrer, TECTOS_DO_FIO_DO_HISTORICO } from "./historico.js"

/**
 * A-009: the sibling media phase. At 40 signals a minute and 8 KiB parts, a
 * 25 MiB video took about 80 minutes, and a reload started it again from part
 * 0. The bar "Getting the files" then stood for hours, and the plan blocked
 * the members' history (D2) for that whole time.
 *
 * - The members' history waits only for the TEXT plan, not for the files.
 * - A video above `videoPeloIrmaoMaxBytes` does not travel through the sibling
 *   history: it stays a post video, which comes in 1 MiB chunks from whoever
 *   has it (S5) when the person opens it.
 */

type Plano = NonNullable<EstadoDoHistorico["plano"]>

const fim = { total: 3, feitas: 3, fim: true } as unknown as Plano["canais"][string]
const aMeio = { total: 3, feitas: 1 } as unknown as Plano["canais"][string]

describe("members history runs during the media phase (A-009)", () => {
  it("only a text plan that still runs holds the members' history", () => {
    const media = { total: 2, feitas: 0, porTrazer: [{ v: "x" }] }
    expect(planoDeTextoACorrer(undefined)).toBe(false)
    // Text pages still coming.
    expect(planoDeTextoACorrer({ comecou: 1, canais: { "!a": aMeio } })).toBe(true)
    // Every channel done, the media list not asked yet: still the text plan.
    expect(planoDeTextoACorrer({ comecou: 1, canais: { "!a": fim } })).toBe(true)
    // Every channel done, only files left: the members' history runs.
    expect(planoDeTextoACorrer({ comecou: 1, canais: { "!a": fim }, media })).toBe(false)
    // A single file someone asked for (`trazerUm`): no text plan.
    expect(planoDeTextoACorrer({ comecou: 1, canais: {}, media })).toBe(false)
    // A stopped plan holds nothing.
    expect(planoDeTextoACorrer({ comecou: 1, canais: { "!a": aMeio }, parado: { em: 1, razao: "sem-irmao" } })).toBe(false)
  })
})

describe("a large video does not travel through the sibling history (A-009)", () => {
  let tectos: { repor: () => void }
  beforeEach(() => {
    tectos = tectosRapidos()
  })
  afterEach(() => tectos.repor())

  it("the plan leaves the large video to the post video path, brings the small one, and ends with nothing lost", async () => {
    const limite = TECTOS_DO_FIO_DO_HISTORICO.videoPeloIrmaoMaxBytes
    Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { videoPeloIrmaoMaxBytes: 4_000 })
    try {
      const { a, b } = doisAparelhos(() => false)
      const video = (n: number) => {
        const bytes = crypto.getRandomValues(new Uint8Array(n))
        return { sha: toBase64(sha256(bytes)), b64: bytesParaBase64(bytes) }
      }
      const pequeno = video(2_000)
      const grande = video(40_000)
      a.contents.history["!dm"] = [mensagem(1)]
      a.contents.videos = { [pequeno.sha]: { b64: pequeno.b64, at: 1 }, [grande.sha]: { b64: grande.b64, at: 2 } }
      b.contents.historico = { inicial: { desde: Date.now() } }
      a.h.aoLigar()
      b.h.aoLigar()
      const acabouJa = await ate(() => acabou(b), 15_000)
      a.h.aoDesligar()
      b.h.aoDesligar()
      expect(acabouJa).toBe(true)
      expect(b.contents.videos?.[pequeno.sha]).toBeDefined()
      expect(b.contents.videos?.[grande.sha]).toBeUndefined()
      expect(b.h.estatisticas.mediaPerdida).toBe(0)
      expect(b.eventos.filter((e) => e.aTrazer).at(-1)?.media).toEqual({ feitas: 1, total: 1 })
    } finally {
      Object.assign(TECTOS_DO_FIO_DO_HISTORICO, { videoPeloIrmaoMaxBytes: limite })
    }
  }, 20_000)
})
