import {
  encodeDeviceCredential,
  EXTENSAO_PERFIS_A_PEDIDO,
  EXTENSAO_PERMISSOES,
  EXTENSAO_RETRATO,
  EXTENSAO_SALAS_PRIVADAS,
  generateIdentity,
  parseServerName,
} from "@enclave/protocol"
import { defaultCapabilities, defaultLifetime, generateKeyPackageWithKey, type KeyPackage } from "ts-mls"
import { describe, expect, it } from "vitest"
import { addMembers, createChannel, declaraPermissoes, declaraSalasPrivadas, generateKeyPackages, joinChannel } from "./group.js"
import { memberAddresses } from "./sender.js"
import { loadSuite } from "./suite.js"

/**
 * The private-room capability (1.4.0). A 1.4.0 leaf declares it; a 1.3.x leaf
 * (which declares the snapshot, the permission model and profiles on request,
 * but not this) does not, and is never seated in a child group. Both still live
 * together in a parent group, with nothing required in the group context.
 */

const HOME = parseServerName("enclave.test")
const CANAL = "!salas:enclave.test"

/** A key package exactly like a 1.3.39 client's: the three older extensions, not this one. */
async function pacote1339(identidade: ReturnType<typeof generateIdentity>): Promise<{ publicPackage: KeyPackage; privatePackage: unknown }> {
  const suite = await loadSuite()
  const base = defaultCapabilities()
  return generateKeyPackageWithKey(
    { credentialType: "basic", identity: encodeDeviceCredential(identidade.credential) },
    {
      ...base,
      ciphersuites: ["MLS_256_XWING_CHACHA20POLY1305_SHA512_Ed25519", "MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519"],
      extensions: [...base.extensions, EXTENSAO_RETRATO, EXTENSAO_PERMISSOES, EXTENSAO_PERFIS_A_PEDIDO],
    },
    defaultLifetime,
    [],
    { signKey: identidade.deviceSigningPrivateKey, publicKey: identidade.deviceSigningPublicKey },
    suite,
  )
}

describe("a capacidade das salas privadas", () => {
  it("as folhas novas declaram-na; uma folha 1.3.39 declara as outras e não esta", async () => {
    const ana = generateIdentity(HOME)
    const [novo] = await generateKeyPackages(ana, 1)
    expect(novo!.publicPackage.leafNode.capabilities.extensions).toContain(EXTENSAO_SALAS_PRIVADAS)
    expect(declaraSalasPrivadas(novo!.publicPackage)).toBe(true)
    const antigo = await pacote1339(ana)
    expect(declaraPermissoes(antigo.publicPackage)).toBe(true)
    expect(declaraSalasPrivadas(antigo.publicPackage)).toBe(false)
  })

  it("uma folha 1.4.0 e uma 1.3.39 vivem no mesmo grupo pai, sem nada exigido no contexto", async () => {
    const ana = generateIdentity(HOME)
    const sala = await createChannel(ana, CANAL)
    const bruno = generateIdentity(HOME)
    const antigo = await pacote1339(bruno)
    const carla = generateIdentity(HOME)
    const [novo] = await generateKeyPackages(carla, 1)
    const entrada = await addMembers(sala, [antigo.publicPackage, novo!.publicPackage])
    expect(entrada.session.state.groupContext.extensions.filter((e) => e.extensionType === "required_capabilities")).toEqual([])
    expect(new Set(memberAddresses(entrada.session.state.ratchetTree).values()).size).toBe(3)
    // The old leaf opens the Welcome of a group that holds a 1.4.0 leaf.
    const lugar = await joinChannel(CANAL, entrada.welcome, antigo.publicPackage, antigo.privatePackage as never)
    expect(lugar.state.groupContext.epoch).toBe(entrada.session.state.groupContext.epoch)
  })
})
