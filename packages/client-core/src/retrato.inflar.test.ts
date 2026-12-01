import { RETRATO_MAX_BYTES } from "@enclave/protocol"
import { describe, expect, it } from "vitest"
import { inflarPerfisQueCabem } from "./retrato.js"
import type { StoredPayload, VaultContents } from "./vault.js"

/**
 * A-065: inviting into a large room decrypted every member's portrait (about
 * 51 MB for 400 members) to fill a 256 KB Welcome portrait that keeps about two
 * of them whole. Now only the newest profiles that can fit are inflated; the
 * rest stay as `{ ref }`, which the portrait sends in the light shape.
 */

const CANAL = "!sala:enclave.test"
const EU = "@eu:enclave.test"
const RETRATO = 96 * 1024

function conteudoCom(membros: number): { conteudo: VaultContents; nomes: string[] } {
  const directory: Record<string, { payload: StoredPayload }> = {}
  const autorias: Record<string, { u: number; autoria: string }> = {}
  const nomes: string[] = []
  for (let i = 0; i < membros; i++) {
    const nome = `@m${i}:enclave.test`
    nomes.push(nome)
    directory[nome] = {
      payload: { t: "profile", displayName: `m${i}`, updatedAt: 1_000 + i, avatar: { ref: `sha${i}`, name: "a.jpg", mediaType: "image/jpeg" } } as unknown as StoredPayload,
    }
    autorias[nome] = { u: 1_000 + i, autoria: "x" }
  }
  return { conteudo: { directory, autoriasDosPerfis: { [CANAL]: autorias } } as unknown as VaultContents, nomes }
}

function contador(): { inflar: (payload: StoredPayload) => Promise<StoredPayload>; vezes: () => number } {
  let vezes = 0
  return {
    inflar: async (payload) => {
      vezes += 1
      const avatar = (payload as unknown as { avatar: Record<string, unknown> }).avatar
      return { ...payload, avatar: { name: avatar["name"], mediaType: avatar["mediaType"], inline: "x".repeat(RETRATO) } } as unknown as StoredPayload
    },
    vezes: () => vezes,
  }
}

describe("inflarPerfisQueCabem", () => {
  it("inviting into a 500-member room decrypts at most 3 portraits, the newest", async () => {
    const { conteudo, nomes } = conteudoCom(500)
    const { inflar, vezes } = contador()
    const directory = await inflarPerfisQueCabem(conteudo, CANAL, [EU, ...nomes], EU, inflar)
    expect(vezes()).toBeLessThanOrEqual(3)
    expect(Math.floor(RETRATO_MAX_BYTES / RETRATO)).toBe(2)
    const inflados = nomes.filter((nome) => "inline" in ((directory[nome]?.payload as unknown as { avatar: object }).avatar))
    expect(inflados).toEqual(["@m499:enclave.test", "@m498:enclave.test"].sort())
    // The others keep the reference: the portrait sends them light.
    expect((directory["@m0:enclave.test"]?.payload as unknown as { avatar: { ref?: string } }).avatar.ref).toBe("sha0")
  })

  it("a member whose profile has no authorship on this channel is never inflated", async () => {
    const { conteudo, nomes } = conteudoCom(3)
    delete (conteudo.autoriasDosPerfis as Record<string, Record<string, unknown>>)[CANAL]?.["@m2:enclave.test"]
    const vistos: string[] = []
    const { inflar } = contador()
    await inflarPerfisQueCabem(conteudo, CANAL, nomes, EU, async (payload) => {
      vistos.push(String((payload as unknown as { displayName: string }).displayName))
      return inflar(payload)
    })
    expect(vistos.sort()).toEqual(["m0", "m1"])
  })
})
