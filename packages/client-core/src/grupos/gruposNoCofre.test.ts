import { describe, expect, it } from "vitest"
import { encodeGroupState } from "ts-mls"
import { addMembers, createChannel, generateKeyPackages, rotateEpoch } from "@enclave/crypto"
import { generateIdentity, parseServerName } from "@enclave/protocol"
import { CofreComGrupos } from "../../testes/cofreComGrupos.js"
import { Vault, type VaultBackend } from "../vault.js"
import { escreverGrupo, esquecerGrupo, lerGrupo } from "./gruposNoCofre.js"
import { migrarGrupos } from "./migracao.js"

/** The guard's two ends, with and without a store, on real MLS groups. */

const CASA = parseServerName("localhost:8448")

async function grupo(canal: string) {
  let g = await createChannel(generateIdentity(CASA), canal)
  const [kp] = await generateKeyPackages(generateIdentity(CASA), 1)
  g = (await addMembers(g, [kp!.publicPackage])).session
  return (await rotateEpoch(g)).session
}

class SemRegistos implements VaultBackend {
  bytes: Uint8Array | null = null
  readonly supportsOsProtection = false
  async read() {
    return this.bytes
  }
  async write(bytes: Uint8Array) {
    this.bytes = bytes
  }
  async clear() {
    this.bytes = null
  }
}

describe("a group kept on this device", () => {
  it("with a store: written compact into a record, read back as the same state, forgotten with the next write", async () => {
    const backend = new CofreComGrupos()
    const vault = new Vault(backend)
    await vault.create("f")
    // A vault born in 1.3.41 has nothing to move: the store starts empty, and takes the first group.
    expect(await migrarGrupos(vault)).toEqual({ feito: "nada" })
    expect(vault.contents.gruposNoArmazem?.canais).toEqual({})
    const g = await grupo("!a:localhost:8448")
    await vault.update((c) => escreverGrupo(vault, c, "!a:localhost:8448", g, new WeakMap()))
    expect(vault.contents.groups).toEqual({})
    const outro = new Vault(backend.copia())
    await outro.unlock("f")
    const lido = await lerGrupo(outro, outro.contents, "!a:localhost:8448")
    expect(encodeGroupState(lido!.state)).toEqual(encodeGroupState(g.state))
    await vault.update((c) => esquecerGrupo(vault, c, "!a:localhost:8448"))
    expect(backend.registos.size).toBe(0)
  })

  it("without a store: inline in the JSON, as before", async () => {
    const backend = new SemRegistos()
    const vault = new Vault(backend)
    await vault.create("f")
    const g = await grupo("!b:localhost:8448")
    await vault.update((c) => escreverGrupo(vault, c, "!b:localhost:8448", g, new WeakMap()))
    expect(typeof vault.contents.groups["!b:localhost:8448"]).toBe("string")
    const lido = await lerGrupo(vault, vault.contents, "!b:localhost:8448")
    expect(encodeGroupState(lido!.state)).toEqual(encodeGroupState(g.state))
  })
})
