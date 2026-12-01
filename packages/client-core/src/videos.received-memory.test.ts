import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { VIDEO_BYTES_POR_PARTE, type ParteDeVideo } from "@enclave/protocol"
import { describe, expect, it, vi } from "vitest"
import { newVaultContents } from "./vault.js"
import { MemoriaDeVideos, resumoDoVideo, VideosDaSessao } from "./videos.js"

/**
 * A-081: a member's device assembles every posted video, live and in recovery,
 * with no tap to play. Once the store holds it, the session memory must not keep
 * it too, and the parts must not stay alive while it is hashed and stored.
 */
const partesVistas: WeakRef<Uint8Array>[] = []
vi.mock("./vault.js", async (original) => {
  const real = await original<typeof import("./vault.js")>()
  return {
    ...real,
    base64ParaBytes: (texto: string) => {
      const bytes = real.base64ParaBytes(texto)
      partesVistas.push(new WeakRef(bytes))
      return bytes
    },
  }
})

setFlagsFromString("--expose-gc")
const gc = runInNewContext("gc") as () => void

const bytes = (n: number): Uint8Array => new Uint8Array(n).map((_, i) => (i * 31 + 7) & 0xff)
const tarefa = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe("a received video and the session memory", () => {
  it("received video not held in memory after store write, and its parts are gone while it is stored", async () => {
    // The sender: prepares and sends the parts.
    const enviadas: ParteDeVideo[] = []
    const autor = new VideosDaSessao({
      conteudo: () => newVaultContents(),
      guardarNoCofre: async () => true,
      enviarParte: async (_canal, parte) => {
        enviadas.push(parte)
      },
      emitir: () => {},
    })
    const { anexo, sha } = await autor.preparar({ bytes: bytes(6 * VIDEO_BYTES_POR_PARTE), name: "v.mp4", mediaType: "video/mp4", duration: 4 })
    await autor.enviarPartes("!feed:x", sha)

    // The member: a store that accepts the video.
    const memoria = new MemoriaDeVideos()
    const armazem = new Map<string, Uint8Array>()
    let vivasAoGuardar = -1
    const leitor = new VideosDaSessao(
      {
        conteudo: () => newVaultContents(),
        guardarNoCofre: async () => false,
        guardarNoArmazem: async (s, b) => {
          gc()
          vivasAoGuardar = partesVistas.filter((p) => p.deref() !== undefined).length
          armazem.set(s, b)
          return true
        },
        noArmazem: (s) => armazem.has(s),
        lerDoArmazem: async (s) => armazem.get(s) ?? null,
        enviarParte: async () => {},
        emitir: () => {},
      },
      memoria,
    )
    leitor.esperar("!feed:x", [anexo])
    partesVistas.length = 0
    // Each part in its own task: a WeakRef keeps its target until the task that made it ends.
    for (const parte of enviadas) {
      await leitor.aoParte("!feed:x", parte, "ana")
      await tarefa()
    }

    expect(armazem.has(sha)).toBe(true)
    expect(leitor.estado(sha)).toEqual({ fase: "pronto" })
    // Not held in the session memory: the store has it, and play reads it from there.
    expect(memoria.total).toBe(0)
    expect(await resumoDoVideo((await leitor.bytesInteiros(sha))!)).toBe(sha)
    // Six parts: while the whole video is stored, at most the last one (still a local) is alive.
    expect(partesVistas).toHaveLength(6)
    expect(vivasAoGuardar).toBeLessThanOrEqual(1)
  })
})
