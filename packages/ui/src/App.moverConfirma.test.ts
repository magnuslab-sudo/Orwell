import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"
import { MOVER_CONFIRMA_EM_MS, MOVER_OBEDECE_ATE_MS } from "./App.js"

/**
 * The mover waits longer than the moved obeys (A-014). The moved person's
 * catch-up obeys a `voice.move` up to `MOVER_RECENTE_MS` old (client-core): a
 * mover that gave up sooner said "not moved" for a move that then happened.
 */
function sessaoDoNucleo(): string {
  // Walk up from cwd: the suite runs both from the package and from the monorepo root.
  let aqui = process.cwd()
  for (let salto = 0; salto < 6; salto++) {
    // Since 1.3.42 (E5a) the constant lives in the send module beside the session.
    const candidato = join(aqui, "packages", "client-core", "src", "sessao", "tiposDoEnvio.ts")
    if (existsSync(candidato)) return candidato
    aqui = dirname(aqui)
  }
  throw new Error("client-core sessao/tiposDoEnvio.ts not found from " + process.cwd())
}

describe("how long a move waits for the person to obey", () => {
  it("mirrors the core's window for obeying a move", () => {
    const fonte = readFileSync(sessaoDoNucleo(), "utf8")
    const encontrado = /const MOVER_RECENTE_MS = ([\d_]+)/.exec(fonte)
    expect(encontrado).not.toBeNull()
    expect(MOVER_OBEDECE_ATE_MS).toBe(Number(encontrado![1]!.replaceAll("_", "")))
  })

  it("waits at least that window plus some slack", () => {
    expect(MOVER_CONFIRMA_EM_MS).toBeGreaterThanOrEqual(MOVER_OBEDECE_ATE_MS + 2_000)
  })
})
