import { afterEach, describe, expect, it } from "vitest"
import { comprimir, descomprimir, tectoDasGuardadas } from "./historico/historico.js"
import { definirPerfilDeMemoria, OrcamentoDeMemoria } from "./orcamentoDeMemoria.js"
import { MemoriaDeVideos, MONTAGENS_BYTES, tectoDasMontagens } from "./videos.js"

/** The subsystems that follow the device's memory budget (A-082), one per test. */

afterEach(() => {
  definirPerfilDeMemoria("computador")
})

const MIB = 1024 * 1024

describe("adoption of the memory budget", () => {
  it("videos: a phone keeps one video in memory, a computer four, and the budget sees them", () => {
    definirPerfilDeMemoria("telemovel")
    const telemovel = new MemoriaDeVideos()
    telemovel.guardar("a", new Uint8Array(20 * MIB))
    telemovel.guardar("b", new Uint8Array(20 * MIB))
    expect(telemovel.obter("a")).toBeNull()
    expect(telemovel.obter("b")).not.toBeNull()
    expect(telemovel.orcamento.uso().porDono.videos).toBe(20 * MIB)
    telemovel.apagar("b")
    expect(telemovel.orcamento.uso().total).toBe(0)

    definirPerfilDeMemoria("computador")
    const computador = new MemoriaDeVideos()
    for (const sha of ["a", "b", "c", "d"]) computador.guardar(sha, new Uint8Array(20 * MIB))
    expect(["a", "b", "c", "d"].every((sha) => computador.obter(sha) !== null)).toBe(true)
  })

  it("videos: the device total wins over the video cap", () => {
    const pequeno = new OrcamentoDeMemoria("computador", {
      total: 30 * MIB,
      tectos: { videos: 100 * MIB, montagens: 0, retidas: 0, guardadas: 0, descomprimido: 0, cache: 0, grupos: 0, porGravar: 0 },
    })
    const memoria = new MemoriaDeVideos(100 * MIB, pequeno)
    memoria.guardar("a", new Uint8Array(20 * MIB))
    memoria.guardar("b", new Uint8Array(20 * MIB))
    expect(memoria.obter("a")).toBeNull()
    expect(pequeno.uso().total).toBe(20 * MIB)
  })

  it("video assemblies and kept history responses (1.3.43): today's caps on a computer, smaller on a phone", () => {
    expect(tectoDasMontagens()).toBe(MONTAGENS_BYTES)
    expect(tectoDasGuardadas()).toBe(16 * MIB)
    definirPerfilDeMemoria("telemovel")
    expect(tectoDasMontagens()).toBe(MONTAGENS_BYTES / 2)
    expect(tectoDasGuardadas()).toBe(8 * MIB)
  })

  it("history inflate: 10 MiB of text opens on a computer and is refused on a phone", async () => {
    const texto = new TextEncoder().encode("x".repeat(10 * MIB))
    const comprimido = await comprimir(texto)
    expect((await descomprimir(comprimido))?.length).toBe(10 * MIB)
    definirPerfilDeMemoria("telemovel")
    expect(await descomprimir(comprimido)).toBeNull()
  })
})
